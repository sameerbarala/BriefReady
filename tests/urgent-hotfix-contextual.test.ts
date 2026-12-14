import { describe, expect, it, vi } from "vitest";
import { inspectDependencies } from "../lib/dependency-graph";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { planningDecisionTopics } from "../lib/planning-coverage";
import { createApi } from "../lib/server/api";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction } from "./fixtures";
import { inventory107, inventory107Extraction } from "./inventory107-fixture";

const body = (data: unknown) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});
const parse = async (response: Response) => {
  expect(response.status).toBe(200);
  return analysisSchema.parse(await response.json());
};
const openQuestion = (result: AnalysisResult, pattern: RegExp) => {
  const found = result.questions.find(({ text, status }) => status === "open" && pattern.test(text));
  expect(found, `Open question matching ${pattern}`).toBeDefined();
  return found!;
};
const gap = (key: string, label: string, text: string) =>
  decision(key, "features", label, null, { status: "missing", intent: "undecided", question: text });

describe("Urgent hotfix reproductions — context-aware short answers & redundant permission conflicts", () => {
  it("reproduces and fixes 'below 10' on 'At what stock level should an alert trigger?' without an unnecessary audit AI call", async () => {
    const extract = vi.fn(async (_messages: unknown, _signal: unknown, operation?: string) =>
      operation === "clarify" ? { ...extraction([]), isProjectRequest: false } : inventory107Extraction);
    // Simulate real Gemini semantic auditor returning partial/insufficient_evidence on short threshold answers if called.
    const audit = vi.fn(async (messages: Parameters<typeof auditSupported>[0]) => {
      const payload = JSON.parse(messages[1].content) as { decisions: { id: string }[] };
      const base = await auditSupported(messages);
      return {
        decisions: base.decisions.map((entry) => {
          const input = payload.decisions.find(({ id }) => id === entry.id);
          if (input && entry.id.includes("stock-threshold")) {
            return {
              ...entry,
              verdict: "partial" as const,
              issue: "threshold" as const,
              explanation: "The answer 'below 10' omits explicit stock quantity and unit wording.",
            };
          }
          return entry;
        }),
      };
    });
    const api = createApi({ guard() {}, secret: () => "urgent-below-10-repro", provider: () => ({ extract, audit }) });

    const initial = await parse(await api.analyse(body({ request: inventory107 })));
    const q = openQuestion(initial, /At what stock level should an alert trigger/i);
    const resolved = await parse(await api.clarify(body({
      state: initial.state, projectId: initial.projectId, revisionId: initial.revisionId,
      questionId: q.id, answer: "below 10",
    })));

    expect(resolved.clarifications.at(-1)).toMatchObject({
      text: "below 10",
      question: "At what stock level should an alert trigger?",
      outcome: "resolved",
    });
    const row = resolved.requirements.find(({ id }) => id === q.requirementId)!;
    expect(row).toMatchObject({
      status: "confirmed",
      intent: "required",
      description: "Low-stock threshold: Trigger below 10.",
      semanticAudit: expect.objectContaining({ verdict: "supported", availability: "deterministic" }),
      evidence: [expect.objectContaining({ quote: "below 10" })],
    });
    expect(resolved.brief.markdown).toContain("Low-stock threshold: Trigger below 10.");
    expect(resolved.questions.some(({ id, status }) => id === q.id && status === "open")).toBe(false);
    expect(resolved.readiness.percentage).toBeGreaterThan(initial.readiness.percentage);
    expect(extract).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("resolves all 11 unambiguous natural answer variations with 0 clarification AI calls while keeping strict vs inclusive distinct", async () => {
    const requestWithOptional = inventory107;
    const extract = vi.fn(async (_messages: unknown, _signal: unknown, operation?: string) =>
      operation === "clarify" ? { ...extraction([]), isProjectRequest: false } : inventory107Extraction);
    const audit = vi.fn(auditSupported);
    const api = createApi({ guard() {}, secret: () => "urgent-11-variations", provider: () => ({ extract, audit }) });

    const initial = await parse(await api.analyse(body({ request: requestWithOptional })));
    let current = initial;
    for (const [pattern, text] of [
      [/allowed to delete products/i, "admin"],
      [/budget/i, "80000"],
      [/delivery date/i, "10 march"],
      [/stock level/i, "below 10"],
      [/fields are required/i, "Name, SKU, price, quantity, category"],
      [/receive low-stock alerts/i, "admin users"],
      [/low-stock alerts be delivered/i, "email"],
    ] as const) {
      const q = openQuestion(current, pattern);
      current = await parse(await api.clarify(body({
        state: current.state, projectId: current.projectId, revisionId: current.revisionId,
        questionId: q.id, answer: text,
      })));
      expect(current.clarifications.at(-1)?.outcome).toBe("resolved");
      expect(current.clarifications.at(-1)?.text).toBe(text);
    }

    expect(current.conflicts).toEqual([]);
    expect(current.questions.filter(({ status }) => status === "open")).toEqual([]);
    expect(current.readiness).toMatchObject({ unclear: 0, missing: 0, percentage: 100 });
    expect(inspectDependencies(current.dependencies)?.activities.every(({ status }) => status === "ready")).toBe(true);
    expect(current.brief.markdown).toContain("Recipients for low-stock alerts: Admin.");
    expect(current.brief.markdown).toContain("Delivery channels for low-stock alerts: Email.");
    // Zero extra extract or audit calls for unambiguous deterministic answers!
    expect(extract).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledTimes(1);

    // Additional threshold phrasings preserve strict (<) vs inclusive (<=) meaning and exact evidence
    for (const [raw, expectedDesc] of [
      ["less than 10", "Low-stock threshold: Trigger below 10."],
      ["under 10 units", "Low-stock threshold: Trigger below 10 units."],
      ["when stock quantity falls below 10 units", "Low-stock threshold: Trigger below 10 units."],
      ["10 or below", "Low-stock threshold: Trigger at or below 10."],
    ] as const) {
      const q = openQuestion(initial, /stock level/i);
      const next = await parse(await api.clarify(body({
        state: initial.state, projectId: initial.projectId, revisionId: initial.revisionId,
        questionId: q.id, answer: raw,
      })));
      const threshold = next.requirements.find((r) => planningDecisionTopics(r).includes("stock-threshold"))!;
      expect(threshold.description).toBe(expectedDesc);
      expect(threshold.semanticAudit).toMatchObject({ verdict: "supported", availability: "deterministic" });
      expect(threshold.evidence[0].quote).toBe(raw);
    }

    // Also verify "yes it is optional" resolves deterministically with 0 AI calls on optional confirmation questions
    const optRequest = "Build a booking portal. Barcode scanning is optional depending on counter hardware.";
    const optInitial = await parse(await api.analyse(body({ request: optRequest })));
    const optExtract = vi.fn(async () => ({ ...extraction([]), isProjectRequest: false }));
    const optAudit = vi.fn(auditSupported);
    const optApi = createApi({ guard() {}, secret: () => "urgent-optional", provider: () => ({
      extract: async (_m, _s, op) => op === "clarify" ? optExtract() : extraction([
        decision("portal", "scope", "Build a booking portal", "Build a booking portal"),
        decision("barcode", "features", "Barcode scanning is optional", "Barcode scanning is optional depending on counter hardware", {
          status: "unclear", intent: "optional", question: "",
        }),
      ]),
      audit: optAudit,
    }) });
    const optStart = await parse(await optApi.analyse(body({ request: optRequest })));
    const optQ = openQuestion(optStart, /Barcode scanning is optional/i);
    const optAfter = await parse(await optApi.clarify(body({
      state: optStart.state, projectId: optStart.projectId, revisionId: optStart.revisionId,
      questionId: optQ.id, answer: "yes it is optional",
    })));
    expect(optAfter.clarifications.at(-1)?.outcome).toBe("resolved");
    expect(optAfter.requirements.find(({ id }) => id === optQ.requirementId)).toMatchObject({
      status: "confirmed", intent: "optional",
    });
    expect(optExtract).not.toHaveBeenCalled();
    expect(optAudit).toHaveBeenCalledTimes(1);
    expect(optInitial.title).toBeTruthy();
  });

  it("handles repeated equivalent, ambiguous, contradictory, and non-blind unknown answers across domains", async () => {
    const request = "Build an IT service desk portal. Roles: Agents and End Users.";
    const initialExtract = extraction([
      decision("desk", "scope", "Build an IT service desk portal", "Build an IT service desk portal"),
      decision("roles", "constraints", "Agents and End Users", "Roles: Agents and End Users"),
      gap("sla-threshold", "SLA escalation threshold", "At what remaining minutes should an alert trigger?"),
      gap("sla-recipients", "SLA alert recipients", "Which users should receive SLA alerts?"),
      gap("sla-channel", "SLA alert delivery", "How should SLA alerts be delivered?"),
    ]);
    const extract = vi.fn(async (_m: unknown, _s: unknown, op?: string) =>
      op === "clarify" ? { ...extraction([]), isProjectRequest: false } : initialExtract);
    const audit = vi.fn(auditSupported);
    const api = createApi({ guard() {}, secret: () => "urgent-cross-domain", provider: () => ({ extract, audit }) });

    const start = await parse(await api.analyse(body({ request })));
    const thresholdQ = openQuestion(start, /remaining minutes/i);

    // Ambiguous answers stay open and are never blindly confirmed
    for (const ambig of ["10", "around 10", "maybe"]) {
      const res = await parse(await api.clarify(body({
        state: start.state, projectId: start.projectId, revisionId: start.revisionId,
        questionId: thresholdQ.id, answer: ambig,
      })));
      expect(res.clarifications.at(-1)?.outcome).toBe("open");
      expect(res.requirements.find(({ id }) => id === thresholdQ.requirementId)?.status).not.toBe("confirmed");
    }

    // Unrecognized role does NOT resolve deterministically
    const recipientQ = openQuestion(start, /SLA alerts/i);
    const unknownRoleRes = await api.clarify(body({
      state: start.state, projectId: start.projectId, revisionId: start.revisionId,
      questionId: recipientQ.id, answer: "Supervisors",
    }));
    expect(unknownRoleRes.status).toBe(422);

    // Valid threshold -> repeated equivalent -> contradictory switches cleanly to conflict review
    const strict = await parse(await api.clarify(body({
      state: start.state, projectId: start.projectId, revisionId: start.revisionId,
      questionId: thresholdQ.id, answer: "below 10",
    })));
    expect(strict.requirements.find(({ id }) => id === thresholdQ.requirementId)?.description).toBe("SLA escalation threshold: Trigger below 10.");

    const equivalent = await parse(await api.clarify(body({
      state: strict.state, projectId: strict.projectId, revisionId: strict.revisionId,
      questionId: thresholdQ.id, answer: "less than 10",
    })));
    expect(equivalent.conflicts).toEqual([]);
    expect(equivalent.clarifications.at(-1)?.outcome).toBe("resolved");

    const conflict = await parse(await api.clarify(body({
      state: equivalent.state, projectId: equivalent.projectId, revisionId: equivalent.revisionId,
      questionId: thresholdQ.id, answer: "10 or below",
    })));
    expect(conflict.conflicts).toHaveLength(1);
    expect(conflict.clarifications.at(-1)?.outcome).toBe("conflict");
  });

  it("eliminates redundant permission-conflict decisions and duplicate questions", async () => {
    const request = [
      "Build a clinic scheduling system.",
      "Roles: Doctors and Receptionists.",
      "The platform must allow receptionists to create, update and cancel appointments, and send delay alerts.",
      "Only Doctors must be allowed to cancel appointments.",
    ].join(" ");
    const broadClause = "The platform must allow receptionists to create, update and cancel appointments, and send delay alerts";
    const limitClause = "Only Doctors must be allowed to cancel appointments";
    const noisyExtraction = extraction([
      decision("clinic", "scope", "Build a clinic scheduling system", "Build a clinic scheduling system"),
      decision("roles", "constraints", "Doctors and Receptionists", "Roles: Doctors and Receptionists"),
      decision("receptionists-cancel", "features", "Receptionists can cancel appointments", broadClause),
      decision("doctors-cancel", "constraints", limitClause, limitClause),
      // Redundant duplicate permission-conflict decisions that AI extraction may emit:
      decision("redundant-cancel-unclear", "constraints", "Restrict appointment cancellation to Doctors", limitClause, {
        status: "unclear", intent: "undecided", question: "Should receptionists be allowed to cancel appointments?",
      }),
      decision("redundant-cancel-missing", "constraints", "Cancellation permission role", null, {
        status: "missing", intent: "undecided", question: "Who can cancel appointments?",
      }),
    ], {
      conflicts: [
        {
          keys: ["receptionists-cancel", "doctors-cancel", "roles"],
          explanation: "Incompatible cancellation permission.",
          evidence: [
            { sourceId: "request", quote: broadClause, occurrence: 0 },
            { sourceId: "request", quote: limitClause, occurrence: 0 },
            { sourceId: "request", quote: "Roles: Doctors and Receptionists", occurrence: 0 },
          ],
        },
      ],
    });

    const extract = vi.fn(async (_m: unknown, _s: unknown, op?: string) =>
      op === "clarify" ? { ...extraction([]), isProjectRequest: false } : noisyExtraction);
    const audit = vi.fn(auditSupported);
    const api = createApi({ guard() {}, secret: () => "urgent-perm-dedup", provider: () => ({ extract, audit }) });

    const initial = await parse(await api.analyse(body({ request })));
    const permissionQuestions = initial.questions.filter(({ status, text }) =>
      status === "open" && /cancel appointments|appointment cancellation/i.test(text));
    expect(permissionQuestions).toHaveLength(1);
    expect(permissionQuestions[0].text).toMatch(/^Who should be allowed to cancel appointments: only Doctors, or receptionists as well\?$/i);
    expect(initial.conflicts).toHaveLength(1);

    // Resolving with "Doctors" resolves all permission questions cleanly with zero leftover duplicate rows
    const after = await parse(await api.clarify(body({
      state: initial.state, projectId: initial.projectId, revisionId: initial.revisionId,
      questionId: permissionQuestions[0].id, answer: "Doctors",
    })));
    expect(after.conflicts).toEqual([]);
    expect(after.questions.some(({ status, text }) =>
      status === "open" && /cancel appointments|appointment cancellation/i.test(text))).toBe(false);
    expect(after.requirements.some(({ status, description }) =>
      status === "confirmed" && /^Only Doctors/i.test(description))).toBe(true);
    expect(after.requirements.some(({ status, description }) =>
      status === "confirmed" && /create appointments/i.test(description))).toBe(true);
    expect(after.requirements.some(({ status, description }) =>
      status === "confirmed" && /update appointments/i.test(description))).toBe(true);
    expect(after.requirements.some(({ status, description }) =>
      status === "confirmed" && /send delay alerts/i.test(description))).toBe(true);
    expect(extract).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledTimes(1);
  });
});
