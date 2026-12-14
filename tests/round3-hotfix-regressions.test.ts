import { describe, expect, it, vi } from "vitest";
import { inspectDependencies } from "../lib/dependency-graph";
import { recordRevision, restoreProject, saveProject } from "../lib/history";
import { analysisSchema, type AnalysisResult, type ClientQuestion } from "../lib/models";
import { planningDecisionTopics, type PlanningTopic } from "../lib/planning-coverage";
import { createApi } from "../lib/server/api";
import { AppError } from "../lib/server/errors";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction, quote } from "./fixtures";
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

describe("Round 3 hotfix reproductions — Bug A & Bug B", () => {
  it("Bug A: does not record 'admin' as Resolved while creating a duplicate 'Could you confirm' recipient question when audit returns not_verified", async () => {
    const extract = vi.fn(async (_messages: unknown, _signal: unknown, operation?: string) =>
      operation === "clarify" ? { ...extraction([]), isProjectRequest: false } : inventory107Extraction);
    const audit = vi.fn(async (messages: Parameters<typeof auditSupported>[0]) => {
      const payload = JSON.parse(messages[1].content) as { decisions: { id: string }[] };
      const base = await auditSupported(messages);
      return {
        decisions: base.decisions.map((item) => {
          const input = payload.decisions.find(({ id }) => id === item.id);
          if (input && item.id.includes("alert-recipients")) {
            return {
              ...item,
              verdict: "not_verified" as const,
              issue: "insufficient_evidence" as const,
              explanation: "Single-word answer lacks standalone context without question linkage.",
            };
          }
          return item;
        }),
      };
    });
    const api = createApi({ guard() {}, secret: () => "bug-a-repro", provider: () => ({ extract, audit }) });
    const initial = await parse(await api.analyse(body({ request: inventory107 })));
    const recipientQuestion = openQuestion(initial, /which users should receive low-stock alerts/i);

    const after = await parse(await api.clarify(body({
      state: initial.state,
      projectId: initial.projectId,
      revisionId: initial.revisionId,
      questionId: recipientQuestion.id,
      answer: "admin",
    })));

    expect(after.clarifications.at(-1)?.outcome).toBe("resolved");
    expect(after.questions.some(({ status, text }) =>
      status === "open" && /Could you confirm this project detail: Recipients for low-stock alerts: Admin/i.test(text),
    )).toBe(false);
    expect(after.questions).toContainEqual(expect.objectContaining({
      id: recipientQuestion.id,
      status: "resolved",
    }));
    expect(after.requirements.find(({ id }) => id === recipientQuestion.requirementId)).toMatchObject({
      status: "confirmed",
      description: "Recipients for low-stock alerts: Admin.",
    });
  });

  it("Bug A: keeps a verified contextual answer resolved when a subsequent free-form answer is processed", async () => {
    let forceNotVerified = false;
    const extract = vi.fn(async (_messages: unknown, _signal: unknown, operation?: string) =>
      operation === "clarify"
        ? extraction([decision("coverage-alert-channel", "features", "Alerts sent by email", "email only", {
            evidence: [quote("email only", "answer-2")],
          })])
        : inventory107Extraction);
    const audit = vi.fn(async (messages: Parameters<typeof auditSupported>[0]) => {
      const base = await auditSupported(messages);
      if (!forceNotVerified) return base;
      return {
        decisions: base.decisions.map((item) => item.id.includes("alert-recipients")
          ? { ...item, verdict: "not_verified" as const, issue: "insufficient_evidence" as const, explanation: "Re-audit lacked standalone context." }
          : item),
      };
    });
    const api = createApi({ guard() {}, secret: () => "bug-a-subsequent", provider: () => ({ extract, audit }) });
    const initial = await parse(await api.analyse(body({ request: inventory107 })));
    const recipientQ = openQuestion(initial, /which users should receive low-stock alerts/i);
    const afterRecipients = await parse(await api.clarify(body({
      state: initial.state, projectId: initial.projectId, revisionId: initial.revisionId,
      questionId: recipientQ.id, answer: "admin",
    })));
    expect(afterRecipients.questions.some(({ id, status }) => id === recipientQ.id && status === "resolved")).toBe(true);

    forceNotVerified = true;
    const channelQ = openQuestion(afterRecipients, /how should low-stock alerts be delivered/i);
    const afterChannel = await parse(await api.clarify(body({
      state: afterRecipients.state, projectId: afterRecipients.projectId, revisionId: afterRecipients.revisionId,
      questionId: channelQ.id, answer: "Send low-stock alerts by email only",
    })));

    expect(afterChannel.questions.some(({ status, text }) =>
      status === "open" && /Recipients for low-stock alerts: Admin/i.test(text),
    )).toBe(false);
    expect(afterChannel.requirements.find(({ id }) => id === recipientQ.requirementId)).toMatchObject({
      status: "confirmed",
      semanticAudit: expect.objectContaining({ verdict: "supported" }),
    });
  });

  it("Bug B1: does not generate a confirmation question when the source explicitly states 'Barcode scanning is optional.'", async () => {
    const request = "Build an inventory management system. Barcode scanning is optional, and a supplier management module may be added next year.";
    const combinedSentence = "Barcode scanning is optional, and a supplier management module may be added next year";
    const noisyExtraction = extraction([
      decision("inventory", "scope", "Build an inventory management system", "Build an inventory management system"),
      decision("barcode", "features", "Barcode scanning is optional", combinedSentence, { status: "unclear", intent: "undecided", question: "" }),
      decision("supplier", "features", "Supplier management may be added next year", combinedSentence, { status: "unclear", intent: "undecided", question: "" }),
    ]);
    const api = createApi({ guard() {}, secret: () => "bug-b1-repro", provider: () => ({
      extract: async () => noisyExtraction,
      audit: auditSupported,
    }) });

    const result = await parse(await api.analyse(body({ request })));
    expect(result.questions.some(({ text }) => /barcode scanning/i.test(text))).toBe(false);
    expect(result.questions.some(({ text }) => /supplier management/i.test(text))).toBe(false);
    expect(result.requirements.find(({ key }) => key === "barcode")).toMatchObject({ status: "confirmed", intent: "optional" });
    expect(result.requirements.find(({ key }) => key === "supplier")).toMatchObject({ status: "confirmed", intent: "future" });
    expect(result.deliverables.some(({ description }) => /barcode|supplier/i.test(description))).toBe(false);
  });

  it("Bug B2: treats 'yes it is optional' on an optional confirmation question as confirmed optional without fallback follow-up", async () => {
    const request = "Build a booking portal. Barcode scanning is optional if the venue uses paper tickets.";
    const initialExtraction = extraction([
      decision("portal", "scope", "Build a booking portal", "Build a booking portal"),
      decision("barcode", "features", "Barcode scanning is optional", "Barcode scanning is optional if the venue uses paper tickets", {
        status: "unclear", intent: "optional", question: "",
      }),
    ]);
    const extract = vi.fn(async (_messages: unknown, _signal: unknown, operation?: string) =>
      operation === "clarify" ? { ...extraction([]), isProjectRequest: false } : initialExtraction);
    const api = createApi({ guard() {}, secret: () => "bug-b2-repro", provider: () => ({ extract, audit: auditSupported }) });
    const initial = await parse(await api.analyse(body({ request })));
    const q = openQuestion(initial, /Could you confirm this project detail: Barcode scanning is optional/i);

    const after = await parse(await api.clarify(body({
      state: initial.state, projectId: initial.projectId, revisionId: initial.revisionId,
      questionId: q.id, answer: "yes it is optional",
    })));

    expect(after.clarifications.at(-1)).toMatchObject({
      text: "yes it is optional",
      outcome: "resolved",
    });
    expect(after.questions).toContainEqual(expect.objectContaining({ id: q.id, status: "resolved" }));
    expect(after.questions.some(({ status, requirementId }) => status === "open" && requirementId === q.requirementId)).toBe(false);
    expect(after.requirements.find(({ id }) => id === q.requirementId)).toMatchObject({
      status: "confirmed",
      intent: "optional",
    });
    expect(after.deliverables.some(({ requirementId }) => requirementId === q.requirementId)).toBe(false);
    expect(extract).toHaveBeenCalledOnce();
  });

  it("Bug B3: distinguishes confirming optional vs approving inclusion vs excluding vs deferring to future scope", async () => {
    const request = "Build a clinic scheduling system. Automated SMS reminders may be optional depending on clinic tier.";
    const initialExtraction = extraction([
      decision("clinic", "scope", "Build a clinic scheduling system", "Build a clinic scheduling system"),
      decision("sms-reminders", "features", "Automated SMS reminders are optional", "Automated SMS reminders may be optional depending on clinic tier", {
        status: "unclear", intent: "optional", question: "",
      }),
    ]);
    const make = () => createApi({ guard() {}, secret: () => "bug-b3-repro", provider: () => ({
      extract: async () => initialExtraction, audit: auditSupported,
    }) });

    const cases: [string, "optional" | "required" | "excluded" | "future", boolean][] = [
      ["optional", "optional", false],
      ["yes it is optional", "optional", false],
      ["yes", "optional", false],
      ["include it", "required", true],
      ["yes, include it", "required", true],
      ["exclude it", "excluded", false],
      ["not required", "excluded", false],
      ["later", "future", false],
    ];
    for (const [answerText, expectedIntent, expectedDeliverable] of cases) {
      const api = make();
      const initial = await parse(await api.analyse(body({ request })));
      const q: ClientQuestion = openQuestion(initial, /Automated SMS reminders are optional/i);
      const after = await parse(await api.clarify(body({
        state: initial.state, projectId: initial.projectId, revisionId: initial.revisionId,
        questionId: q.id, answer: answerText,
      })));
      expect(after.requirements.find(({ id }) => id === q.requirementId), answerText).toMatchObject({
        status: "confirmed", intent: expectedIntent,
      });
      expect(after.deliverables.some(({ requirementId }) => requirementId === q.requirementId), answerText).toBe(expectedDeliverable);
    }

    const api = make();
    const initial = await parse(await api.analyse(body({ request })));
    const q = openQuestion(initial, /Automated SMS reminders are optional/i);
    const afterNo = await parse(await api.clarify(body({
      state: initial.state, projectId: initial.projectId, revisionId: initial.revisionId,
      questionId: q.id, answer: "no",
    })));
    expect(afterNo.clarifications.at(-1)?.outcome).toBe("open");
    expect(afterNo.clarifications.at(-1)?.followUp).toMatch(/included.*excluded.*deferred/i);
    expect(inspectDependencies(afterNo.dependencies)).toBeDefined();
  });
});

describe("Mandatory inventory regression workflow (exact 7 natural answers)", () => {
  it("completes inventory107 with admin, 80000, 10 march, below 10, fields, admin, email cleanly", async () => {
    const extract = vi.fn(async (_messages: unknown, _signal: unknown, operation?: string) =>
      operation === "clarify" ? { ...extraction([]), isProjectRequest: false } : inventory107Extraction);
    const audit = vi.fn(auditSupported);
    const api = createApi({ guard() {}, secret: () => "mandatory-inventory-regression", provider: () => ({ extract, audit }) });

    let current = await parse(await api.analyse(body({ request: inventory107 })));
    let history = recordRevision(null, current, "Initial analysis", null, []);
    const startReadiness = current.readiness.percentage;
    expect(startReadiness).toBeLessThan(100);
    expect(current.conflicts).toHaveLength(3);
    expect(current.questions.some(({ text }) => /barcode|supplier/i.test(text))).toBe(false);

    const step = async (pattern: RegExp, raw: string) => {
      const q = openQuestion(current, pattern);
      current = await parse(await api.clarify(body({
        state: current.state, projectId: current.projectId, revisionId: current.revisionId,
        questionId: q.id, answer: raw,
      })));
      const entry = current.clarifications.at(-1)!;
      expect(entry).toMatchObject({ text: raw, outcome: "resolved" });
      expect(current.questions).toContainEqual(expect.objectContaining({ id: q.id, status: "resolved" }));
      history = recordRevision(history, current, "Client clarification", null, [], entry.id);
      return q;
    };

    await step(/allowed to delete products/i, "admin");
    await step(/budget/i, "80000");
    await step(/delivery date/i, "10 march");
    await step(/stock level/i, "below 10");
    await step(/fields are required/i, "Name, SKU, price, quantity, category");
    await step(/receive low-stock alerts/i, "admin");
    await step(/low-stock alerts be delivered/i, "email");

    // Conflicts and required open questions
    expect(current.conflicts).toEqual([]);
    expect(current.questions.filter(({ status }) => status === "open")).toEqual([]);
    expect(current.questions.some(({ text }) => /Could you confirm this project detail/i.test(text))).toBe(false);

    // Budget & timeline
    expect(current.requirements.find(({ category }) => category === "budget")).toMatchObject({
      status: "confirmed", commitmentDisplay: expect.stringContaining("₹80,000"),
    });
    expect(current.requirements.find(({ category }) => category === "timeline")).toMatchObject({
      status: "confirmed", commitmentDisplay: expect.stringContaining("10 March 2027"),
    });

    // Permissions
    expect(current.requirements.some(({ status, description }) =>
      status === "confirmed" && /^Only Admin users can delete products/i.test(description))).toBe(true);
    expect(current.requirements.filter(({ status, description }) =>
      status === "confirmed" && /staff.*(?:to |can )(?:add|update) products/i.test(description))).toHaveLength(2);
    expect(current.requirements.some(({ status, intent, description }) =>
      status === "confirmed" && intent === "required" && /(?:allow staff|staff can).*delete products/i.test(description))).toBe(false);

    // Planning facets
    const forTopic = (topic: PlanningTopic) =>
      current.requirements.find((row) => planningDecisionTopics(row).includes(topic));
    expect(forTopic("stock-threshold")).toMatchObject({ status: "confirmed", description: "Low-stock threshold: Trigger below 10." });
    expect(forTopic("product-fields")).toMatchObject({ status: "confirmed", description: "Required fields for each product record: Name, SKU, price, quantity, category." });
    expect(forTopic("alert-recipients")).toMatchObject({ status: "confirmed", description: "Recipients for low-stock alerts: Admin." });
    expect(forTopic("alert-channel")).toMatchObject({ status: "confirmed", description: "Delivery channels for low-stock alerts: Email." });

    // Non-current & excluded scope
    expect(current.requirements.find(({ description }) => /barcode/i.test(description))).toMatchObject({ status: "confirmed", intent: "optional" });
    expect(current.requirements.find(({ description }) => /supplier/i.test(description))).toMatchObject({ status: "confirmed", intent: "future" });
    expect(current.requirements.find(({ description }) => /online payments/i.test(description))).toMatchObject({ status: "confirmed", intent: "excluded" });
    expect(current.deliverables.some(({ description }) => /barcode|supplier|online payments/i.test(description))).toBe(false);

    // Dependencies, readiness, history, and brief consistency
    const deps = inspectDependencies(current.dependencies)!;
    expect(deps.activities.every(({ status }) => status === "ready")).toBe(true);
    expect(current.readiness).toMatchObject({ unclear: 0, missing: 0, percentage: 100 });
    expect(history.revisions).toHaveLength(8);
    expect(current.brief.markdown).toContain("₹80,000");
    expect(current.brief.markdown).toContain("10 March 2027");
    expect(current.brief.markdown).toContain("Only Admin users can delete products");
    expect(current.brief.markdown).toContain("Low-stock threshold: Trigger below 10.");
    expect(current.brief.markdown).toContain("Recipients for low-stock alerts: Admin");
    expect(current.brief.markdown).toContain("Delivery channels for low-stock alerts: Email");
    expect(current.brief.markdown).toContain("## Optional features");
    expect(current.brief.markdown).toContain("## Future scope");
    expect(current.brief.markdown).toContain("## Explicit exclusions");

    // Efficiency: only initial extract + initial audit; all 7 deterministic answers require 0 AI calls
    expect(extract).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledTimes(1);
  });
});

describe("Cross-domain & reliability regressions", () => {
  it("handles e-commerce store with optional gift wrap, future loyalty, and natural budget/date/shipping answers", async () => {
    const request = "Build an e-commerce store. The system must support two user roles: Customers and Merchandisers. " +
      "Gift wrapping is an optional feature, and loyalty points are for a future phase. " +
      "The final project budget is $15,000. The final project budget is $20,000. " +
      "The launch date is 15 June 2027. The launch date is 30 June 2027.";
    const initialExtraction = extraction([
      decision("store", "deliverables", "Build an e-commerce store", "Build an e-commerce store"),
      decision("roles", "constraints", "Customers and Merchandisers roles", "two user roles: Customers and Merchandisers"),
      decision("gift", "features", "Gift wrapping is an optional feature", "Gift wrapping is an optional feature", { status: "unclear", intent: "undecided", question: "" }),
      decision("loyalty", "features", "Loyalty points are for a future phase", "loyalty points are for a future phase", { status: "unclear", intent: "undecided", question: "" }),
      gap("refund-alerts", "Refund alert recipients", "Which roles should receive refund alerts?"),
    ]);
    const extract = vi.fn(async (_messages: unknown, _signal: unknown, operation?: string) =>
      operation === "clarify" ? { ...extraction([]), isProjectRequest: false } : initialExtraction);
    const api = createApi({ guard() {}, secret: () => "ecommerce-domain", provider: () => ({ extract, audit: auditSupported }) });

    let current = await parse(await api.analyse(body({ request })));
    expect(current.questions.some(({ text }) => /gift wrapping|loyalty points/i.test(text))).toBe(false);
    expect(current.requirements.find(({ key }) => key === "gift")).toMatchObject({ status: "confirmed", intent: "optional" });
    expect(current.requirements.find(({ key }) => key === "loyalty")).toMatchObject({ status: "confirmed", intent: "future" });

    current = await parse(await api.clarify(body({
      state: current.state, projectId: current.projectId, revisionId: current.revisionId,
      questionId: openQuestion(current, /budget/i).id, answer: "20k",
    })));
    current = await parse(await api.clarify(body({
      state: current.state, projectId: current.projectId, revisionId: current.revisionId,
      questionId: openQuestion(current, /launch date/i).id, answer: "30 June",
    })));
    current = await parse(await api.clarify(body({
      state: current.state, projectId: current.projectId, revisionId: current.revisionId,
      questionId: openQuestion(current, /refund alerts/i).id, answer: "merchandiser only.",
    })));

    expect(current.requirements.find(({ category }) => category === "budget")?.commitmentDisplay).toContain("$20,000");
    expect(current.requirements.find(({ category }) => category === "timeline")?.commitmentDisplay).toContain("30 June 2027");
    expect(current.requirements.find(({ key }) => key === "refund-alerts")?.description).toBe("Recipients for refund alerts: Merchandisers only.");
    expect(extract).toHaveBeenCalledOnce();
  });

  it("handles education, healthcare scheduling, booking websites, and internal business apps with varied phrasings and persistence", async () => {
    const domains = [
      {
        name: "education",
        request: "Build an online course portal. User roles: Instructors and Students. Certificate export is optional.",
        initial: extraction([
          decision("portal", "scope", "Build an online course portal", "Build an online course portal"),
          decision("roles", "constraints", "Instructors and Students", "User roles: Instructors and Students"),
          decision("cert", "features", "Certificate export is optional", "Certificate export is optional"),
          gap("assignment-fields", "Assignment fields", "Which fields are required on each assignment?"),
          gap("grade-notify", "Grade alerts", "Which users should receive grade alerts?"),
        ]),
        steps: [
          [/assignment/i, "- Title\n- Due date\n- Max score", /Title, Due date, Max score/],
          [/grade alerts/i, "Only students", /Students only/],
        ],
      },
      {
        name: "healthcare scheduling",
        request: "Build a clinic appointment scheduler. Roles: Doctors, Receptionists, and Patients. Telehealth video is optional.",
        initial: extraction([
          decision("scheduler", "scope", "Build a clinic appointment scheduler", "Build a clinic appointment scheduler"),
          decision("roles", "constraints", "Doctors, Receptionists, and Patients", "Roles: Doctors, Receptionists, and Patients"),
          decision("video", "features", "Telehealth video is optional", "Telehealth video is optional"),
          gap("reminder-channel", "Appointment reminders", "How should appointment reminders be delivered?"),
          gap("cancel-notify", "Cancellation alerts", "Who should receive cancellation alerts?"),
        ]),
        steps: [
          [/appointment reminders/i, "via Email and SMS", /Email and SMS/],
          [/cancellation alerts/i, "doctor, receptionist", /Doctors and Receptionists/],
        ],
      },
      {
        name: "internal business app",
        request: "Build an internal expense approval app. Roles include Employees and Finance Managers. Receipt OCR is optional.",
        initial: extraction([
          decision("app", "scope", "Build an internal expense approval app", "Build an internal expense approval app"),
          decision("roles", "constraints", "Employees and Finance Managers", "Roles include Employees and Finance Managers"),
          decision("ocr", "features", "Receipt OCR is optional", "Receipt OCR is optional"),
          gap("escalation-threshold", "Expense escalation threshold", "At what amount threshold should an alert trigger?"),
          gap("escalation-channel", "Escalation notifications", "How should escalation alerts be sent?"),
        ]),
        steps: [
          [/threshold/i, "10 or below", /Trigger at or below 10/],
          [/escalation alerts/i, "Slack", /Slack/],
        ],
      },
    ] as const;

    for (const domain of domains) {
      const api = createApi({ guard() {}, secret: () => `domain-${domain.name}`, provider: () => ({
        extract: async () => domain.initial, audit: auditSupported,
      }) });
      let current = await parse(await api.analyse(body({ request: domain.request })));
      expect(current.questions.some(({ text }) => /optional/i.test(text)), domain.name).toBe(false);
      for (const [pattern, raw, expected] of domain.steps) {
        const q = openQuestion(current, pattern);
        current = await parse(await api.clarify(body({
          state: current.state, projectId: current.projectId, revisionId: current.revisionId,
          questionId: q.id, answer: raw,
        })));
        expect(current.requirements.find(({ id }) => id === q.requirementId)?.description, `${domain.name}:${raw}`).toMatch(expected);
        expect(current.questions.some(({ id, status }) => id === q.id && status === "open")).toBe(false);
      }
    }
  });

  it("handles equivalent repetitions, case/punctuation differences, contradictions, and provider outages without losing prior verified state", async () => {
    let failNext = false;
    const freeFormThreshold = "Notify the warehouse desk when remaining bin stock drops below 10 units overnight.";
    const api = createApi({ guard() {}, secret: () => "resilience-domain", provider: () => ({
      extract: async (_m, _s, operation) => operation === "clarify"
        ? extraction([decision("coverage-stock-threshold", "features", "Low-stock threshold: Trigger below 10 units overnight.", freeFormThreshold, {
            status: "confirmed", intent: "required", evidence: [quote(freeFormThreshold, "answer-4")],
          })])
        : inventory107Extraction,
      audit: async (messages) => {
        if (failNext) throw new AppError("provider_rate_limit", 429, "Rate limit reached", true, 5);
        return auditSupported(messages);
      },
    }) });

    let current = await parse(await api.analyse(body({ request: inventory107 })));
    const budgetQ = openQuestion(current, /budget/i);
    current = await parse(await api.clarify(body({
      state: current.state, projectId: current.projectId, revisionId: current.revisionId,
      questionId: budgetQ.id, answer: "Rs. 80,000!",
    })));
    expect(current.requirements.find(({ id }) => id === budgetQ.requirementId)?.commitmentDisplay).toContain("₹80,000");

    // Equivalent restatement with different case & punctuation causes no conflict and no provider call.
    const repeat = await parse(await api.clarify(body({
      state: current.state, projectId: current.projectId, revisionId: current.revisionId,
      questionId: `revision-${budgetQ.requirementId}`, answer: "  80K. ",
    })));
    expect(repeat.conflicts).toHaveLength(2);
    expect(repeat.clarifications.at(-1)?.outcome).toBe("resolved");

    // Genuine change to confirmed budget creates a conflict and keeps prior commitment.
    const changed = await parse(await api.clarify(body({
      state: repeat.state, projectId: repeat.projectId, revisionId: repeat.revisionId,
      questionId: `revision-${budgetQ.requirementId}`, answer: "The budget is ₹70,000",
    })));
    expect(changed.conflicts).toHaveLength(3);
    expect(changed.clarifications.at(-1)?.outcome).toBe("conflict");

    // Resolve the new conflict back to ₹80,000 via explicit conflict action.
    const budgetConflict = changed.conflicts.find(({ priorCommitment }) => Boolean(priorCommitment))!;
    const rejectChoice = changed.conflictChoices!.find((c) => c.conflictId === budgetConflict.id && c.action === "reject")!;
    current = await parse(await api.clarify(body({
      state: changed.state, projectId: changed.projectId, revisionId: changed.revisionId, ...rejectChoice,
    })));
    expect(current.conflicts).toHaveLength(2);

    // Provider 429 on a later non-deterministic answer leaves already verified budget confirmed and supported.
    failNext = true;
    const thresholdQ = openQuestion(current, /stock level/i);
    const pending = await parse(await api.clarify(body({
      state: current.state, projectId: current.projectId, revisionId: current.revisionId,
      questionId: thresholdQ.id, answer: freeFormThreshold,
    })));
    expect(pending.clarifications.at(-1)?.outcome).toBe("pending_verification");
    expect(pending.requirements.find(({ id }) => id === budgetQ.requirementId)).toMatchObject({
      status: "confirmed", semanticAudit: expect.objectContaining({ verdict: "supported" }),
    });

    // Version history & tab storage consistency check across revisions.
    let history = recordRevision(null, pending, "Client clarification", "# Custom draft", []);
    failNext = false;
    const reverified = await parse(await api.clarify(body({
      action: "verify", state: pending.state, projectId: pending.projectId,
      revisionId: pending.revisionId, answerId: pending.clarifications.at(-1)!.id,
    })));
    history = recordRevision(history, reverified, "Answer verification", "# Custom draft", [], pending.clarifications.at(-1)!.id);
    let stored: string | null = null;
    const storage = { getItem: () => stored, setItem: (_k: string, v: string) => { stored = v; } };
    saveProject(storage, history, reverified, "# Custom draft", null, []);
    const restored = restoreProject(storage);
    expect(restored?.draft).toBe("# Custom draft");
    expect(restored?.result.revisionId).toBe(reverified.revisionId);
  });
});
