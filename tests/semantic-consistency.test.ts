import { describe, expect, it, vi } from "vitest";
import { deriveAnalysis, initialSnapshot, supportedText } from "../lib/analysis";
import { inspectDependencies } from "../lib/dependency-graph";
import { compareSnapshots } from "../lib/history";
import { analysisSchema, type Requirement } from "../lib/models";
import { reconcileVerifiedDecisions } from "../lib/reconciliation";
import { createApi } from "../lib/server/api";
import { auditSnapshot, type AuditMessages } from "../lib/server/semantic-audit";
import { decision, extraction, quote } from "./fixtures";
import { inventoryExtraction, inventoryRequest } from "./inventory-coverage-fixture";

const verified = { verdict: "supported", issue: "none", explanation: "The source verifies the action.",
  availability: "completed", needsReview: false, evidenceIndices: [0] } as const;
const partial = { verdict: "partial", issue: "permission", explanation: "The rendered wording incorrectly includes delete.",
  availability: "completed", needsReview: true, evidenceIndices: [0] } as const;
const source = (text: string) => ({ id: "request", kind: "request" as const, questionId: null, text });
const inventoryQuote = inventoryExtraction.decisions[0].evidence[0].quote;
const combined = decision("compound-staff", "features", "Allow staff to add and update products.", inventoryQuote,
  { status: "unclear", needsReview: true });
const signal = () => new AbortController().signal;

function withAudit(row: Requirement, review = false): Requirement {
  return { ...row, semanticAudit: { ...(review ? partial : verified), evidenceIndices: [0] } };
}

function auditResponse(messages: AuditMessages, restrictionRefs = [0, 1], rejectUpdate = false) {
  const { decisions } = JSON.parse(messages[1].content) as { decisions: { id: string }[] };
  return { decisions: decisions.map(({ id }) => ({
    id,
    ...(id === "decision-compound-staff" || (rejectUpdate && id === "decision-product-update")
      ? { verdict: "partial", issue: "permission", explanation: partial.explanation, evidence: [0] }
      : { verdict: "supported", issue: "none", explanation: id === "decision-admin-delete"
        ? "Both passages support the exclusive permission." : verified.explanation,
      evidence: id === "decision-admin-delete" ? restrictionRefs : [0] }),
  })) };
}

describe("audited action equivalence", () => {
  it.each([
    ["hospital", "Nurses", "view", "update", "patient records"],
    ["documents", "Editors", "create", "publish", "documents"],
    ["e-commerce", "Managers", "add", "edit", "product listings"],
    ["employees", "Supervisors", "view", "approve", "leave requests"],
    ["education", "Instructors", "create", "update", "courses"],
  ])("consolidates only the audited atomic equivalents in %s", (_domain, actor, first, second, object) => {
    const text = `The platform must allow ${actor} to ${first} and ${second} ${object}`;
    const snapshot = initialSnapshot(extraction([
      decision("first", "features", `${actor} can ${first} ${object}`, text),
      decision("second", "features", `${actor} can ${second} ${object}`, text),
      decision("combined", "scope", `Allow ${actor} to ${first} and ${second} ${object}`, text),
      decision("same-atomic", "features", `Allow ${actor} to ${first} ${object}`, text),
    ]), source(text));
    snapshot.requirements = snapshot.requirements.map((row) =>
      ["first", "second", "combined", "same-atomic"].includes(row.key) ? withAudit(row, row.key === "combined") : row);
    const before = deriveAnalysis(snapshot);
    const reconciled = reconcileVerifiedDecisions(snapshot);
    const after = deriveAnalysis(reconciled);
    expect(after.requirements.some(({ key }) => key === "combined" || key === "same-atomic")).toBe(false);
    expect(after.deliverables.map(({ requirementId }) => requirementId)).toEqual(["decision-first", "decision-second"]);
    expect(reconciled.aliases).toEqual(expect.arrayContaining([
      { formerId: "decision-combined", decisionId: "decision-first" },
      { formerId: "decision-same-atomic", decisionId: "decision-first" },
    ]));
    expect(compareSnapshots(before, after).rows).toContainEqual(expect.objectContaining({ kind: "reconciled" }));
    expect(before.requirements).toContainEqual(expect.objectContaining({ id: "decision-combined" }));
    const atomicOnly = deriveAnalysis({ ...snapshot, requirements: snapshot.requirements.filter(({ key }) =>
      key !== "combined" && key !== "same-atomic") });
    expect(after.readiness).toEqual(atomicOnly.readiness);
    expect(after.dependencies?.nodes.some(({ id }) => id.includes("decision-combined"))).toBe(false);
    expect(after.deliverables.every(({ evidence }) => evidence[0].quote === text)).toBe(true);
  });

  it.each([
    ["different actor", "Allow managers to add and update products", "Staff can add and update products", {}],
    ["different object", "Allow staff to add and update orders", "Staff can add and update products", {}],
    ["condition", "Allow staff to add and update products after approval", "Staff can add and update products", {}],
    ["permission limit", "Only staff can add and update products", "Staff can add and update products", {}],
    ["exception", "Allow staff to add and update products except archived products", "Staff can add and update products", {}],
    ["open question", "Allow staff to add and update products", "Staff can add and update products", { question: "Whose stock may Staff update?" }],
    ["separate exception", "Allow staff to add and update products", "Staff can add and update products; except archived products", {}],
    ["revision", "Allow staff to add and update products", "Staff can add and update products. This replaced the previous permission", {}],
  ] as const)("retains the compound with %s", (_case, description, text, patch) => {
    const clause = "Staff can add and update products";
    const snapshot = initialSnapshot(extraction([
      decision("first", "features", "Staff can add products", clause),
      decision("second", "features", "Staff can update products", clause),
      decision("combined", "features", description, clause, { status: "unclear", ...patch }),
    ]), source(text));
    snapshot.requirements = snapshot.requirements.map((row) => withAudit(row, row.key === "combined"));
    expect(reconcileVerifiedDecisions(snapshot).requirements.some(({ key }) => key === "combined")).toBe(true);
  });

  it("preserves an unresolved condition flagged by the audit even when the wording matches", () => {
    const text = "Staff can add and update products";
    const snapshot = initialSnapshot(extraction([
      decision("first", "features", "Staff can add products", text),
      decision("second", "features", "Staff can update products", text),
      decision("combined", "features", "Allow staff to add and update products", text),
    ]), source(text));
    snapshot.requirements = snapshot.requirements.map((row) => row.key === "combined"
      ? { ...withAudit(row, true), semanticAudit: { ...partial, issue: "condition", evidenceIndices: [0],
        explanation: "Review whether approval remains a prerequisite." } } : withAudit(row));
    expect(reconcileVerifiedDecisions(snapshot).requirements.some(({ key }) => key === "combined")).toBe(true);
  });

  it("does not discard unique source evidence shared by neither atomic decision", () => {
    const first = "Staff can add products";
    const second = "Staff can update products";
    const full = "Staff can add and update products";
    const snapshot = initialSnapshot(extraction([
      decision("first", "features", first, first),
      decision("second", "features", second, second),
      decision("combined", "features", full, full),
    ]), source([first, second, full].join(". ")));
    snapshot.requirements = snapshot.requirements.map((row) => withAudit(row));
    expect(reconcileVerifiedDecisions(snapshot).requirements.some(({ key }) => key === "combined")).toBe(true);
  });
});

describe("permission audit scope", () => {
  const input = extraction([...inventoryExtraction.decisions, combined]);
  const audit = (refs: number[], rejectUpdate = false) => (messages: AuditMessages) =>
    Promise.resolve(auditResponse(messages, refs, rejectUpdate));

  it("removes the redundant unclear inventory decision after one audit and preserves its atomic results", async () => {
    const provider = { extract: vi.fn(async () => input), audit: vi.fn(audit([0, 1])) };
    const api = createApi({ provider: () => provider, guard: () => {}, secret: () => "semantic-fixture" });
    const response = await api.analyse(new Request("http://briefready.test/api/analyse", { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: inventoryRequest }) }));
    const result = analysisSchema.parse(await response.json());
    expect(provider.extract).toHaveBeenCalledTimes(1);
    expect(provider.audit).toHaveBeenCalledTimes(1);
    expect(result.requirements.some(({ key }) => key === combined.key)).toBe(false);
    expect(result.risks.some(({ requirementIds }) => requirementIds.includes("decision-compound-staff"))).toBe(false);
    expect(result.questions.filter(({ status }) => status === "open")).toHaveLength(6);
    expect(result.questions.map(({ text }) => text)).toEqual(expect.arrayContaining([
      "Which fields are required on each product record?",
      "At what stock level should an alert trigger?",
      "Which users should receive low-stock alerts?",
      "How should low-stock alerts be delivered?",
    ]));
    const stockAlert = inspectDependencies(result.dependencies)?.activities.find(({ node }) => node.id === "activity:stock-alert");
    expect(stockAlert?.status).toBe("blocked");
    expect(stockAlert?.direct.map(({ requirementId }) => requirementId)).toEqual(expect.arrayContaining([
      "decision-coverage-stock-threshold", "decision-coverage-alert-recipients", "decision-coverage-alert-channel",
    ]));
    expect(result.deliverables.map(({ description }) => description)).toEqual(expect.arrayContaining([
      "staff can add products", "staff can update products", "receive low-stock alerts",
    ]));
    expect(result.conflicts).toHaveLength(2);
    const restriction = result.requirements.find(({ key }) => key === "admin-delete")!;
    expect(restriction.evidence.map(({ quote }) => quote)).toEqual(["Only Admin users can delete products", inventoryQuote]);
    expect(restriction.semanticAudit).toMatchObject({ verdict: "supported", evidenceIndices: [0] });
    expect(restriction.semanticAudit?.explanation).toContain("specific restriction limits");
    expect(JSON.parse(provider.audit.mock.calls[0][0][1].content).decisions.find(({ id }: { id: string }) => id === restriction.id)
      .evidence.map(({ role }: { role: string }) => role)).toEqual(["specific_restriction", "broader_conflicting_wording"]);
  });

  it("keeps the compound under human review if an atomic action lacks verified support", async () => {
    const snapshot = initialSnapshot(input, source(inventoryRequest));
    const audited = await auditSnapshot(snapshot, { extract: async () => input, audit: audit([0], true) }, signal());
    const result = deriveAnalysis(reconcileVerifiedDecisions(audited));
    const row = result.requirements.find(({ key }) => key === combined.key)!;
    expect(row.status).toBe("unclear");
    expect(row.semanticAudit).toMatchObject({ verdict: "not_verified", issue: "insufficient_evidence", needsReview: true });
    expect(row.semanticAudit?.explanation).not.toContain("includes delete");
    expect(result.deliverables.some(({ requirementId }) => requirementId === row.id)).toBe(false);
  });

  it("keeps the audited action wording when only historical evidence is attached", () => {
    const snapshot = initialSnapshot(input, source(inventoryRequest));
    const row = snapshot.requirements.find(({ key }) => key === "product-add")!;
    const older = snapshot.requirements.find(({ key }) => key === "admin-delete")!.evidence[0];
    expect(supportedText({ ...row, currentEvidenceCount: 1, evidence: [row.evidence[0], older] }))
      .toBe(supportedText(row));
  });

  it("requires the exclusive source for a supported verdict and preserves unrelated conflicts", async () => {
    const snapshot = initialSnapshot(input, source(inventoryRequest));
    const audited = await auditSnapshot(snapshot, { extract: async () => input, audit: audit([1]) }, signal());
    const result = deriveAnalysis(reconcileVerifiedDecisions(audited));
    const row = result.requirements.find(({ key }) => key === "admin-delete")!;
    expect(row.semanticAudit).toMatchObject({ verdict: "not_verified", issue: "insufficient_evidence" });
    expect(result.conflicts).toEqual(expect.arrayContaining(snapshot.conflicts));
    expect(result.questions.filter(({ priority, text }) => priority === "high" && text.startsWith("Who should be allowed"))).toHaveLength(1);
    expect(result.deliverables.some(({ description }) => /staff.*delete/i.test(description))).toBe(false);
  });

  it("does not promote an explicitly rejected restriction that cites both sources", async () => {
    const rejected = (messages: AuditMessages) => {
      const response = auditResponse(messages);
      return Promise.resolve({ decisions: response.decisions.map((entry) => entry.id === "decision-admin-delete"
        ? { ...entry, verdict: "partial", issue: "permission", explanation: "The two statements leave implementation review open." } : entry) });
    };
    const audited = await auditSnapshot(initialSnapshot(input, source(inventoryRequest)),
      { extract: async () => input, audit: rejected }, signal());
    const result = deriveAnalysis(reconcileVerifiedDecisions(audited));
    expect(result.requirements.find(({ key }) => key === "admin-delete")?.semanticAudit?.verdict).toBe("partial");
  });

  it("retains a later conflicting permission question and the original evidence", () => {
    const text = inventoryRequest + " Staff can delete products.";
    const snapshot = initialSnapshot(extraction([...input.decisions,
      decision("separate-delete-grant", "features", "Staff can delete products", null, {
        status: "confirmed", intent: "required", evidence: [quote("Staff can delete products")],
      }),
    ]), source(text));
    const permission = snapshot.conflicts.find(({ id }) => id.startsWith("conflict-request-permission-"))!;
    expect(permission.evidence.map(({ quote }) => quote)).toContain("Staff can delete products");
    expect(deriveAnalysis(snapshot).questions.filter(({ text, priority }) => text.startsWith("Who should be allowed") &&
      priority === "high")).toHaveLength(1);
  });
});

it.each([
  ["Nurses", "view", "update", "delete", "patient records", "Clinicians"],
  ["Editors", "create", "edit", "publish", "documents", "Reviewers"],
  ["Staff", "add", "update", "remove", "product listings", "Managers"],
  ["Coordinators", "create", "edit", "approve", "leave requests", "Supervisors"],
  ["Tutors", "create", "update", "publish", "courses", "Instructors"],
])("keeps the explicit limit separate from the broader wording for %s", async (actor, first, second, limited, object, authority) => {
  const broad = `The platform must allow ${actor} to ${first}, ${second} and ${limited} ${object}`;
  const limit = `Only ${authority} can ${limited} ${object}`;
  const input = extraction([]);
  const snapshot = initialSnapshot(input, source(`${broad}. The following restriction qualifies the broader permission. ${limit}.`));
  const audited = await auditSnapshot(snapshot, { extract: async () => input, audit: async (messages) => {
    const { decisions } = JSON.parse(messages[1].content) as { decisions: { id: string; evidence: { index: number }[] }[] };
    return { decisions: decisions.map(({ id, evidence }) => ({
      id, verdict: "supported", issue: "none", explanation: "Both passages support this action.",
      evidence: evidence.map(({ index }) => index),
    })) };
  } }, signal());
  const result = deriveAnalysis(reconcileVerifiedDecisions(audited));
  expect(result.requirements.find(({ description }) => description === limit)).toMatchObject({
    status: "confirmed", category: "constraints", semanticAudit: { verdict: "supported", evidenceIndices: [0] },
    evidence: [expect.objectContaining({ quote: limit }), expect.objectContaining({ quote: broad })],
  });
  const contradictory = initialSnapshot(input, source(`${broad}. The following restriction qualifies the broader permission. ${limit}. ${actor} can ${limited} ${object}.`));
  const disputed = deriveAnalysis(contradictory);
  expect(disputed.questions.filter(({ text, priority }) =>
    text.startsWith("Who should be allowed") && priority === "high")).toHaveLength(1);
  expect(disputed.deliverables.map(({ description }) => description)).toEqual(expect.arrayContaining([
    `${actor} can ${first} ${object}`, `${actor} can ${second} ${object}`,
  ]));
  expect(disputed.deliverables.some(({ description }) => description.includes(` ${limited} `))).toBe(false);
});
