import { expect, it, vi } from "vitest";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { applyClarification, deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { inspectDependencies } from "../lib/dependency-graph";
import { AppError } from "../lib/server/errors";
import { createApi } from "../lib/server/api";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction, quote } from "./fixtures";
import { adminCorrection, disputedExtraction, disputedInventory, planningPatch, thresholdCorrection } from "./clarification105-fixture";

const post = (body: unknown) => new Request("http://localhost/api", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const result = async (response: Response) => analysisSchema.parse(await response.json());
const findQuestion = (state: AnalysisResult, pattern: RegExp) =>
  state.questions.find(({ text, status }) => status === "open" && pattern.test(text))!;

it("applies the reported three-sentence correction to the signed permission conflict", async () => {
  const extract = vi.fn().mockResolvedValueOnce(disputedExtraction).mockResolvedValue(extraction([]));
  const audit = vi.fn(auditSupported);
  const api = createApi({ provider: () => ({ extract, audit }), guard() {}, secret: () => "fictional-105" });
  const before = await result(await api.analyse(post({ request: disputedInventory })));
  expect(before.conflicts).toHaveLength(3);
  const question = findQuestion(before, /who should be allowed|deletion|delete products/i);
  const after = await result(await api.clarify(post({ state: before.state, questionId: question.id, answer: adminCorrection })));
  expect(after.clarifications.at(-1)?.outcome).toBe("resolved");
  expect(after.questions.find(({ id }) => id === question.id)?.status).toBe("resolved");
  expect(after.conflicts).toEqual(before.conflicts.filter(({ requirementIds }) => !requirementIds.includes(question.requirementId)));
  expect(after.requirements.find(({ id }) => id === question.requirementId)).toMatchObject({
    status: "confirmed", currentEvidenceCount: 2,
    semanticAudit: { verdict: "supported", availability: "deterministic" },
  });
  expect(after.deliverables.some(({ description }) => /staff can delete/i.test(description))).toBe(false);
  expect(after.deliverables.map(({ description }) => description)).toEqual(expect.arrayContaining(["staff can add products", "staff can update products"]));
  expect(extract).toHaveBeenCalledTimes(1);
  expect(audit).toHaveBeenCalledTimes(1);
  const unaffected = before.requirements.filter(({ id }) => !before.conflicts.find(({ requirementIds }) =>
    requirementIds.includes(question.requirementId))!.requirementIds.includes(id));
  expect(after.requirements).toEqual(expect.arrayContaining(unaffected));
  expect(after.questions.filter(({ status }) => status === "resolved").map(({ id }) => id)).toEqual([question.id]);
  const replay = await result(await api.clarify(post({ state: after.state, questionId: question.id, answer: adminCorrection })));
  expect(replay.revisionId).toBe(after.revisionId);
  expect(replay.clarifications).toHaveLength(1);
  expect(extract).toHaveBeenCalledTimes(1);
});

it.each([
  ["commerce", "Staff", "Managers", "add", "edit", "remove", "listings"],
  ["healthcare", "Receptionists", "Clinicians", "create", "view", "cancel", "appointments"],
  ["education", "Tutors", "Instructors", "create", "update", "publish", "courses"],
  ["banking", "Clerks", "Supervisors", "create", "view", "approve", "transfer drafts"],
  ["employees", "Coordinators", "Managers", "create", "update", "approve", "leave requests"],
  ["travel", "Agents", "Managers", "create", "edit", "cancel", "bookings"],
  ["restaurant", "Editors", "Owners", "add", "update", "publish", "menus"],
  ["documents", "Editors", "Reviewers", "create", "edit", "publish", "documents"],
  ["mobile", "Members", "Moderators", "add", "edit", "remove", "entries"],
  ["SaaS", "Analysts", "Owners", "create", "update", "delete", "reports"],
])("scopes the correction in %s without requiring the word override", (_domain, actor, authority, first, second, limited, object) => {
  const broad = `The system must allow ${actor} to ${first}, ${second} and ${limited} ${object}`;
  const answer = `Only ${authority} can ${limited} ${object}. ${actor} can ${first} and ${second} ${object}, but they cannot ${limited} ${object}.`;
  const before = initialSnapshot(extraction([]), { id: "request", kind: "request", questionId: null,
    text: `${broad}. Only ${authority} can ${limited} ${object}. ${actor} can ${limited} ${object}.` });
  const question = deriveAnalysis(before).questions.find(({ text }) => text.startsWith("Who should be allowed"))!;
  const source = { id: "answer-1", kind: "clarification" as const, questionId: question.id, text: answer };
  const after = applyClarification(before, extraction([]), source, question);
  expect(after.conflicts).toHaveLength(0);
  expect(after.resolved.map(({ id }) => id)).toContain(question.id);
  expect(after.requirements.find(({ id }) => id === question.requirementId)?.evidence.slice(0, 2).map(({ quote }) => quote))
    .toEqual([`Only ${authority} can ${limited} ${object}.`, `they cannot ${limited} ${object}.`]);
});

it.each([
  "Only Admin users can delete products. Staff can delete products.",
  "Only Admin users can delete products unless Staff are on duty.",
  "Maybe only Admin users can delete products.",
  "Only Admin can delete orders. Staff may also delete products.",
])("preserves an unresolved permission with ambiguous or conflicting evidence: %s", (answer) => {
  const snapshot = initialSnapshot(disputedExtraction, { id: "request", text: disputedInventory, kind: "request", questionId: null });
  const question = deriveAnalysis(snapshot).questions.find(({ text }) => text.startsWith("Who should be allowed"))!;
  const after = applyClarification(snapshot, extraction([]), { id: "answer-1", kind: "clarification", questionId: question.id, text: answer }, question);
  expect(after.conflicts).toHaveLength(3);
  expect(after.clarifications.at(-1)?.outcome).toBe("open");
});

it("retains a separate addition in a permission correction even if the model omitted it", async () => {
  const extract = vi.fn().mockResolvedValueOnce(disputedExtraction).mockResolvedValue(extraction([]));
  const audit = vi.fn(auditSupported);
  const api = createApi({ provider: () => ({ extract, audit }), guard() {}, secret: () => "fictional-addition" });
  const before = await result(await api.analyse(post({ request: disputedInventory })));
  const question = findQuestion(before, /delete products/i);
  const after = await result(await api.clarify(post({ state: before.state, questionId: question.id, answer: adminCorrection + " Include CSV export." })));
  expect(after.clarifications).toHaveLength(1);
  expect(after.clarifications[0].outcome).toBe("resolved");
  expect(after.conflicts).toHaveLength(2);
  expect(after.requirements.find(({ id }) => id === question.requirementId)?.semanticAudit?.availability).toBe("deterministic");
  expect(after.deliverables.some(({ description }) => /CSV export/i.test(description))).toBe(true);
  expect(extract).toHaveBeenCalledTimes(2);
});

it("keeps a recorded threshold pending on audit failure and retries verification without duplicating the answer", async () => {
  const extract = vi.fn().mockResolvedValueOnce(disputedExtraction).mockResolvedValue(extraction([
    planningPatch("coverage-stock-threshold", "Stock falls below 10 units", thresholdCorrection),
  ]));
  const audit = vi.fn(auditSupported).mockImplementationOnce(auditSupported).mockImplementationOnce(async () => {
    throw new AppError("provider_rate_limit", 429, "Wait", true, 19);
  });
  const api = createApi({ provider: () => ({ extract, audit }), guard() {}, secret: () => "fictional-pending" });
  const before = await result(await api.analyse(post({ request: disputedInventory })));
  const question = findQuestion(before, /stock level/i);
  const response = await api.clarify(post({ state: before.state, questionId: question.id, answer: thresholdCorrection }));
  expect(response.headers.get("retry-after")).toBe("19");
  const pending = await result(response);
  expect(pending.clarifications[0].outcome).toBe("pending_verification");
  expect(pending.questions.find(({ id }) => id === question.id)?.status).toBe("verification_pending");
  expect(pending.requirements.filter(({ id }) => id !== question.requirementId))
    .toEqual(before.requirements.filter(({ id }) => id !== question.requirementId));
  expect(pending.requirements.find(({ id }) => id === question.requirementId)?.status).toBe("unclear");
  const verify = () => api.clarify(post({ action: "verify", state: pending.state, answerId: "answer-1",
    projectId: pending.projectId, revisionId: pending.revisionId }));
  const after = await result(await verify());
  expect(after.questions.find(({ id }) => id === question.id)?.status).toBe("resolved");
  expect(after.clarifications).toHaveLength(1);
  expect(extract).toHaveBeenCalledTimes(1);
  expect(audit).toHaveBeenCalledTimes(3);
  expect(JSON.parse(audit.mock.calls[2][0][1].content).decisions.map(({ id }: { id: string }) => id)).toEqual([question.requirementId]);
  const stock = inspectDependencies(after.dependencies)?.activities.find(({ node }) => node.id === "activity:stock-alert");
  expect(stock?.status).toBe("blocked");
  expect(stock?.direct.map(({ requirementId }) => requirementId)).toEqual(expect.arrayContaining([
    "decision-coverage-alert-recipients", "decision-coverage-alert-channel",
  ]));
  expect(stock?.direct.some(({ requirementId }) => requirementId === question.requirementId)).toBe(false);
});

it("treats an older grant quoted in a later answer as historical and reopens only on a fresh conflicting grant", () => {
  const before = initialSnapshot(disputedExtraction, { id: "request", text: disputedInventory, kind: "request", questionId: null });
  const permission = deriveAnalysis(before).questions.find(({ text }) => text.startsWith("Who should be allowed"))!;
  const first = applyClarification(before, extraction([]), { id: "answer-1", kind: "clarification", questionId: permission.id, text: adminCorrection }, permission);
  const topic = deriveAnalysis(first).questions.find(({ text }) => /stock level/i.test(text))!;
  const historical = "Previously, Staff could delete products";
  const patch = extraction([
    decision("stale-grant", "features", "Staff can delete products", null,
      { status: "confirmed", intent: "required", evidence: [quote("Staff could delete products", "answer-2")] }),
  ]);
  const after = applyClarification(first, patch, { id: "answer-2", kind: "clarification", questionId: topic.id, text: historical + "." }, topic);
  expect(after.requirements.some(({ key }) => key === "stale-grant")).toBe(false);
  expect(after.conflicts).toHaveLength(2);
  const overturned = applyClarification(first, extraction([]), {
    id: "answer-2", kind: "clarification", questionId: topic.id, text: "Staff can delete products.",
  }, topic);
  expect(overturned.conflicts).toHaveLength(3);
  expect(deriveAnalysis(overturned).questions.find(({ id }) => id === permission.id)?.status).toBe("open");
});

it.each([
  ["features", "Include CSV export", "Exclude CSV export", "excluded"],
  ["features", "Keep 3 audit reports", "Keep 5 audit reports", "required"],
  ["responsibilities", "The client supplies menu photographs", "The vendor supplies menu photographs", "required"],
  ["acceptance", "The report must render in 3 seconds", "The report must render in 2 seconds", "required"],
] as const)("binds an explicitly quoted replacement to the selected %s decision", (category, old, next, intent) => {
  const input = extraction([decision("exact-target", category, old, old)], { conflicts: [{
    keys: ["exact-target"], explanation: "Select the effective scope.",
    evidence: [quote(old), quote("The acceptance of the original scope is disputed")],
  }] });
  const prior = initialSnapshot(input, { kind: "request", id: "request", questionId: null,
    text: old + ". The acceptance of the original scope is disputed." });
  const question = deriveAnalysis(prior).questions.find(({ requirementId }) => requirementId === "decision-exact-target")!;
  const answer = { kind: "clarification" as const, id: "answer-1", questionId: question.id, text: `Replace “${old}” with “${next}”.` };
  const output = extraction([decision("exact-target", category, next, null, {
    status: "confirmed", intent, evidence: [quote(next, answer.id)],
  })]);
  const revised = applyClarification(prior, output, answer, question);
  expect(revised.conflicts).toHaveLength(0);
  expect(revised.clarifications[0].outcome).toBe("resolved");
  expect(revised.requirements.find(({ id }) => id === question.requirementId)).toMatchObject({
    status: "confirmed", intent, currentEvidenceCount: 1, evidence: [
      expect.objectContaining({ quote: next, sourceId: "answer-1" }),
      expect.objectContaining({ quote: old, sourceId: "request" }),
      expect.objectContaining({ quote: "The acceptance of the original scope is disputed", sourceId: "request" }),
    ],
  });
});

it("can resolve the narrower restriction flagged by an audit of the original combined sentence", async () => {
  const { inventoryExtraction, inventoryRequest } = await import("./inventory-coverage-fixture");
  const extract = vi.fn().mockResolvedValue(inventoryExtraction);
  const audit = vi.fn(async (messages: Parameters<typeof auditSupported>[0]) => {
    const response = await auditSupported(messages);
    return { decisions: response.decisions.map((row) => row.id === "decision-admin-delete" ?
      { ...row, verdict: "not_verified", issue: "conflict" } : row) };
  });
  const api = createApi({ provider: () => ({ extract, audit }), guard() {}, secret: () => "combined-105" });
  const before = await result(await api.analyse(post({ request: inventoryRequest })));
  const question = findQuestion(before, /delete products/i);
  expect(before.conflicts).toHaveLength(3);
  const after = await result(await api.clarify(post({ state: before.state, questionId: question.id, answer: adminCorrection })));
  expect(after.conflicts).toHaveLength(2);
  expect(after.clarifications[0].outcome).toBe("resolved");
  expect(extract).toHaveBeenCalledTimes(1);
  expect(audit).toHaveBeenCalledTimes(1);
});

it("uses a local change set when the grammar proves a single threshold answer", async () => {
  const extract = vi.fn().mockResolvedValueOnce(disputedExtraction).mockResolvedValue(extraction([
    decision("unsafe-extra", "features", "Allow staff to delete products", null, {
      status: "confirmed", intent: "required", evidence: [quote(thresholdCorrection, "answer-1")],
    }),
  ], { conflicts: [{
    keys: ["product-add"], explanation: "An unrelated proposal was returned.",
    evidence: [quote("The system must allow staff to add, update and delete products"), quote(thresholdCorrection, "answer-1")],
  }] }));
  const api = createApi({ provider: () => ({ extract, audit: auditSupported }), guard() {}, secret: () => "bounded-105" });
  const before = await result(await api.analyse(post({ request: disputedInventory })));
  const question = findQuestion(before, /stock level/i);
  const after = await result(await api.clarify(post({ state: before.state, questionId: question.id, answer: thresholdCorrection })));
  expect(extract).toHaveBeenCalledTimes(1);
  expect(after.clarifications[0].outcome).toBe("resolved");
  expect(after.conflicts).toEqual(before.conflicts);
  expect(after.requirements.filter(({ id }) => id !== question.requirementId))
    .toEqual(before.requirements.filter(({ id }) => id !== question.requirementId));
});
