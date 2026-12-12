import { expect, test } from "vitest";
import { createApi } from "../lib/server/api";
import { auditSupported } from "./dependency-fixtures";
import { compareSnapshots, recordRevision, restoreProject, saveProject } from "../lib/history";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { openState, sealState } from "../lib/server/state";
import { proposal, proposalPatch, versionInitial, versionRequest } from "./version-fixtures";
import { travelExtraction, travelFieldPatch, travelFields, travelRequest, travelRouting, travelRoutingPatch } from "./reconciliation-fixtures";

const secret = "version-history-fixture";
const post = (body: object) => new Request("http://localhost", {
  method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
});
const parsed = async (response: Response) => {
  const body = await response.json();
  expect(response.status, JSON.stringify(body.error)).toBe(200);
  return analysisSchema.parse(body);
};
const choiceFor = (result: AnalysisResult, text: string) => {
  const choice = result.conflictChoices?.find(({ conflictId, alternative }) =>
    result.conflicts.find(({ id }) => id === conflictId)?.evidence[alternative]?.quote.includes(text));
  expect(choice, text).toBeDefined();
  return { ...choice, state: result.state, projectId: result.projectId, revisionId: result.revisionId };
};

test("three revisions, proposed changes, both signed outcomes and retry semantics", async () => {
  let providerCalls = 0;
  let classification = true;
  const api = createApi({ secret: () => secret, guard: () => {}, provider: () => ({
    audit: auditSupported, extract: async (messages) => {
      providerCalls++;
      return JSON.parse(messages[1].content).clarificationContext ? { ...proposalPatch, isProjectRequest: classification } : versionInitial;
    },
  }) });
  const first = await parsed(await api.analyse(post({ request: versionRequest })));
  expect(first.conflicts).toHaveLength(2);
  let history = recordRevision(null, first, "Initial analysis", null, []);
  const budget = choiceFor(first, "₹40,000");
  expect((await api.clarify(post({ ...budget, projectId: crypto.randomUUID() }))).status).toBe(409);
  expect((await api.clarify(post({ ...budget, alternative: 63 }))).status).toBe(409);
  expect((await api.clarify(post({ ...budget, state: first.state + "a" }))).status).toBe(400);
  const second = await parsed(await api.clarify(post(budget)));
  expect(second.conflicts).toHaveLength(1);
  expect(second.brief.markdown).toContain("₹40,000");
  expect(second.readiness.percentage).toBeGreaterThan(first.readiness.percentage);
  expect(second.questions.find(({ requirementId, status }) => requirementId === budget.decisionId && status === "open")).toBeUndefined();
  expect(second.risks.some(({ requirementIds }) => requirementIds.includes(budget.decisionId!))).toBe(false);
  expect((await parsed(await api.clarify(post(budget)))).revisionId).toBe(second.revisionId);
  expect((await api.clarify(post({ ...budget, state: second.state }))).status).toBe(409);
  history = recordRevision(history, second, "Conflict accepted", "# Human draft", [first.deliverables[0].id]);
  const deadline = choiceFor(second, "25 January 2027");
  const third = await parsed(await api.clarify(post(deadline)));
  expect(third.conflicts).toHaveLength(0);
  expect(third.brief.markdown).toContain("25 January 2027");
  expect(third.dependencies).toBeDefined();
  history = recordRevision(history, third, "Conflict accepted", "# Human draft", [first.deliverables[0].id]);
  expect(history.revisions.map(({ number }) => number)).toEqual([1, 2, 3]);
  expect(compareSnapshots(history.revisions[0].snapshot, history.revisions[2].snapshot).counts.modified).toBe(2);
  expect(history.revisions[0].snapshot.conflicts).toHaveLength(2);
  expect(Object.isFrozen(history.revisions[0].snapshot.requirements[0])).toBe(true);
  expect(recordRevision(history, third, "Conflict accepted", null, []).revisions).toHaveLength(3);

  const changed = await parsed(await api.clarify(post({ state: third.state, questionId: `revision-${budget.decisionId}`, answer: proposal })));
  expect(changed.conflicts).toHaveLength(1);
  classification = false;
  const independentlyDetected = await parsed(await api.clarify(post({
    state: third.state, questionId: `revision-${budget.decisionId}`, answer: proposal,
  })));
  expect(independentlyDetected.conflicts).toEqual(changed.conflicts);
  const accepted = await parsed(await api.clarify(post(choiceFor(changed, "₹55,000"))));
  const rejected = await parsed(await api.clarify(post(choiceFor(changed, "₹40,000"))));
  expect(accepted.resolutions?.at(-1)?.action).toBe("accept");
  expect(rejected.resolutions?.at(-1)?.action).toBe("reject");
  for (const [result, active] of [[accepted, "₹55,000"], [rejected, "₹40,000"]] as const) {
    expect(result.conflicts).toHaveLength(0);
    const activeBudget = result.requirements.find(({ id }) => id === budget.decisionId)!;
    expect(activeBudget.evidence[0].quote).toContain(active);
    expect(activeBudget.evidence.map(({ quote }) => quote).join()).toContain("₹25,000");
    expect(activeBudget.semanticAudit?.verdict).toBe("supported");
    expect(result.sources[0].text).toBe(versionRequest);
    expect(result.clarifications).toHaveLength(1);
  }
  const repeated = await parsed(await api.clarify(post({
    state: rejected.state, questionId: `revision-${budget.decisionId}`, answer: proposal,
  })));
  expect(repeated.revisionId).toBe(rejected.revisionId);
  expect(providerCalls).toBe(3);
});

test("aliases remain traceable through non-adjacent reconciled snapshots", async () => {
  let answers = 0;
  const api = createApi({ secret: () => secret, guard: () => {}, provider: () => ({
    audit: auditSupported, extract: async (messages) => JSON.parse(messages[1].content).clarificationContext
      ? [travelFieldPatch, travelRoutingPatch][answers++] : travelExtraction,
  }) });
  const first = await parsed(await api.analyse(post({ request: travelRequest })));
  const fields = await parsed(await api.clarify(post({ state: first.state, questionId: "question-booking-form-fields", answer: travelFields })));
  const routing = await parsed(await api.clarify(post({ state: fields.state, questionId: "question-coverage-enquiry-form-recipient", answer: travelRouting })));
  const history = [first, fields, routing].reduce<ReturnType<typeof recordRevision> | null>(
    (prior, next) => recordRevision(prior, next, prior ? "Client clarification" : "Initial analysis", null, []), null)!;
  const [base, , last] = history.revisions;
  expect(last.snapshot.questions.filter(({ status, text }) => status === "open" && /form submissions|form fields/.test(text))).toEqual([]);
  const comparison = compareSnapshots(base.snapshot, last.snapshot);
  expect(comparison.rows.filter(({ kind }) => kind === "removed")).toEqual([]);
  expect(comparison.rows).toContainEqual(expect.objectContaining({ kind: "reconciled",
    before: expect.objectContaining({ id: "decision-booking-submission-destination" }),
    after: expect.objectContaining({ id: "decision-coverage-enquiry-form-recipient", status: "confirmed" }),
  }));
  expect(comparison.activityChanges).toContainEqual({ label: "Build form submission", before: "blocked", after: "ready" });
  expect(last.snapshot.dependencies?.nodes.some((node) => node.type === "decision" && node.resolution === "satisfied")).toBe(true);
});

test("storage round-trip, corrupted and incompatible data, quota and signed expiry", async () => {
  const api = createApi({ secret: () => secret, guard: () => {}, provider: () => ({ extract: async () => versionInitial }) });
  const result = await parsed(await api.analyse(post({ request: versionRequest })));
  const history = recordRevision(null, result, "Initial analysis", null, []);
  let content: string | null = null;
  const storage = { getItem: () => content, setItem: (_key: string, value: string) => { content = value; } };
  saveProject(storage, history, result, "# Edited", null, [result.deliverables[0].id]);
  const recovered = restoreProject(storage)!;
  expect(recovered.draft).toBe("# Edited");
  expect(recovered.history.revisions[0].id).toBe(history.revisions[0].id);
  expect(recovered.result.sources[0].text).toBe(versionRequest);
  expect(recovered.done).toEqual([result.deliverables[0].id]);
  content = "{";
  expect(() => restoreProject(storage)).toThrow();
  saveProject(storage, history, result, null, null, []);
  content = JSON.stringify({ ...JSON.parse(content), version: 0 });
  expect(() => restoreProject(storage)).toThrow();
  expect(() => saveProject({ setItem: () => { throw new DOMException("Full", "QuotaExceededError"); } },
    history, result, null, null, [])).toThrow("Full");
  const expired = sealState(openState(result.state, secret), secret, Date.now() - 1);
  expect((await api.clarify(post({ ...choiceFor(result, "₹40,000"), state: expired }))).status).toBe(400);
  expect(recovered.history.revisions[0].snapshot.conflicts).toHaveLength(2);
});

test("comparison distinguishes real removal, addition and reconciliation", async () => {
  const api = createApi({ secret: () => secret, guard: () => {}, provider: () => ({ extract: async () => versionInitial }) });
  const result = await parsed(await api.analyse(post({ request: versionRequest })));
  const before = recordRevision(null, result, "Initial analysis", null, []).revisions[0].snapshot;
  const [removed, alias, changed, ...others] = before.requirements;
  const after = { ...before, aliases: [{ formerId: alias.id, decisionId: changed.id }], requirements: [
    { ...changed, intent: "optional" as const, evidence: [] }, { ...removed, id: "new-decision" }, ...others,
  ] };
  expect(compareSnapshots(before, after).counts).toEqual({ added: 1, removed: 1, modified: 1, reconciled: 1 });
  expect(compareSnapshots(before, before).rows).toEqual([]);
});

test("an explicit maximum constrains adjudication independently of budget labels", async () => {
  const api = createApi({ secret: () => secret, guard: () => {}, provider: () => ({ extract: async () => versionInitial }) });
  const result = await parsed(await api.analyse(post({ request: versionRequest + " The maximum project budget is ₹30,000." })));
  const forbidden = result.conflicts.find(({ evidence }) => evidence.some(({ quote }) => quote.includes("₹40,000")))!;
  const alternative = forbidden.evidence.findIndex(({ quote }) => quote.includes("₹40,000"));
  const decisionId = forbidden.requirementIds[0];
  expect((await api.clarify(post({ state: result.state, projectId: result.projectId, revisionId: result.revisionId,
    conflictId: forbidden.id, decisionId, alternative, action: "accept" }))).status).toBe(409);
  const accepted = await parsed(await api.clarify(post(choiceFor(result, "₹25,000"))));
  expect(accepted.brief.markdown).toContain("₹25,000");
  expect(accepted.brief.markdown).toContain("₹30,000");
});
