import { expect, it, vi } from "vitest";
import { inspectDependencies } from "../lib/dependency-graph";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { planningDecisionTopics, type PlanningTopic } from "../lib/planning-coverage";
import { createApi } from "../lib/server/api";
import { adminCorrection } from "./clarification105-fixture";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction, quote } from "./fixtures";
import { inventory107, inventory107Extraction } from "./inventory107-fixture";

const post = (data: unknown) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});
const parse = async (response: Response) => analysisSchema.parse(await response.json());
const active = (row: AnalysisResult["requirements"][number]) => row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length);
const alert = (result: AnalysisResult) => inspectDependencies(result.dependencies)?.activities.find(({ node }) =>
  node.label === "Implement stock alert");

it("reconciles the requested inventory fixture and keeps work blocked until its actual prerequisites are verified", async () => {
  const fields = "Product fields: product ID, name, SKU, category, price and quantity.";
  const provider = {
    extract: vi.fn().mockResolvedValueOnce(inventory107Extraction).mockResolvedValueOnce(extraction([
      decision("coverage-product-fields", "features", "Product record fields", null, {
        status: "confirmed", intent: "required", evidence: [quote(fields, "answer-4")],
      }),
    ])),
    audit: vi.fn(auditSupported),
  };
  const api = createApi({ guard() {}, secret: () => "fictional-inventory", provider: () => provider });
  let state = await parse(await api.analyse(post({ request: inventory107 })));
  const answer = async (requirementId: string, text: string) => {
    const question = state.questions.find((q) => q.requirementId === requirementId && q.status === "open")!;
    expect(question, requirementId).toBeDefined();
    state = await parse(await api.clarify(post({ state: state.state, questionId: question.id, answer: text })));
    expect(state.questions).toContainEqual(expect.objectContaining({ id: question.id, status: "resolved" }));
  };
  const requirementFor = (topic: PlanningTopic) => state.requirements.find((row) => planningDecisionTopics(row).includes(topic))!;
  const assertBlockedBy = (topics: PlanningTopic[]) => {
    const current = alert(state);
    expect(current?.status).toBe("blocked");
    expect(current?.direct.map(({ requirementId }) => requirementId)).toEqual(expect.arrayContaining(topics.map((topic) => requirementFor(topic).id)));
  };
  const permissions = (action: string) => state.requirements.filter(({ description, status }) =>
    status === "confirmed" && new RegExp(`staff.*(?:to |can )${action} products$`, "i").test(description));

  expect(state.conflicts).toHaveLength(3);
  const deletion = state.conflicts.find(({ id }) => id.includes("permission"))!;
  const budget = state.conflicts.find(({ evidence }) => evidence.some(({ quote }) => quote.includes("₹80,000")))!;
  const delivery = state.conflicts.find(({ evidence }) => evidence.some(({ quote }) => quote.includes("10 March 2027")))!;
  expect(budget.evidence.map(({ quote }) => quote).join(" ")).toMatch(/₹60,000.*₹80,000/);
  expect(delivery.evidence.map(({ quote }) => quote).join(" ")).toMatch(/20 February 2027.*10 March 2027/);
  for (const [term, intent] of [["barcode", "optional"], ["supplier", "future"], ["online payments", "excluded"]] as const) {
    const rows = state.requirements.filter(({ description }) => description.toLowerCase().includes(term));
    expect(rows).toContainEqual(expect.objectContaining({ intent }));
    expect(rows.every(({ id }) => state.deliverables.every(({ requirementId }) => requirementId !== id) &&
      state.questions.every(({ requirementId }) => requirementId !== id))).toBe(true);
  }
  expect(permissions("add")).toHaveLength(1);
  expect(permissions("update")).toHaveLength(1);
  for (const topic of ["product-fields", "stock-threshold", "alert-recipients", "alert-channel"] as const) {
    expect(requirementFor(topic).status).toBe("missing");
  }
  assertBlockedBy(["stock-threshold", "alert-recipients", "alert-channel"]);
  await answer(deletion.requirementIds[0], adminCorrection);
  expect(state.conflicts.map(({ id }) => id).sort()).toEqual([budget.id, delivery.id].sort());
  const restriction = state.requirements.find(({ id }) => id === deletion.requirementIds[0])!;
  expect(restriction.description).toMatch(/^Only Admin users can delete products/i);
  expect(active(restriction).map(({ quote }) => quote).join(" ")).toContain("must not be allowed to delete products");
  expect(restriction.evidence.slice(restriction.currentEvidenceCount).some(({ sourceId, quote }) =>
    sourceId === "request" && /add, update and delete products/.test(quote))).toBe(true);
  expect(permissions("add")).toHaveLength(1);
  expect(permissions("update")).toHaveLength(1);
  expect(state.requirements.filter(({ intent, status, description }) => intent === "required" && status === "confirmed" &&
    /(?:allow staff|staff can).*delete products/i.test(description))).toEqual([]);
  await answer(budget.requirementIds[0], "Use ₹80,000.");
  await answer(delivery.requirementIds[0], "Use 10 March 2027.");
  expect(state.conflicts).toEqual([]);
  expect(provider.extract).toHaveBeenCalledTimes(1);
  expect(provider.audit).toHaveBeenCalledTimes(1);
  await answer(requirementFor("product-fields").id, fields);
  assertBlockedBy(["stock-threshold", "alert-recipients", "alert-channel"]);
  await answer(requirementFor("stock-threshold").id, "Trigger when quantity falls below 10 units.");
  assertBlockedBy(["alert-recipients", "alert-channel"]);
  await answer(requirementFor("alert-recipients").id, "Admin users only.");
  assertBlockedBy(["alert-channel"]);
  await answer(requirementFor("alert-channel").id, "Email.");
  expect(alert(state)?.status).toBe("ready");
  expect(provider.extract).toHaveBeenCalledTimes(2);
  expect(provider.audit).toHaveBeenCalledTimes(5);
  expect(state.brief.markdown).toContain("₹80,000");
  expect(state.brief.markdown).toContain("10 March 2027");
});

it("keeps separate permission scopes and merges equivalent exact spans when the model repeats a key", async () => {
  const grant = "Allow editors to publish articles";
  const equivalent = "Editors can publish articles";
  const scoped = "Editors can publish articles in the archive";
  const input = extraction([
    decision("publish", "features", grant, grant, { explanation: "Explicit permission." }),
    decision("publish", "features", equivalent, equivalent, { evidence: [quote(equivalent, "request", 0)] }),
    decision("archive", "features", scoped, scoped),
  ]);
  const api = createApi({ guard() {}, secret: () => "fictional-permissions",
    provider: () => ({ extract: async () => input, audit: auditSupported }) });
  const result = await parse(await api.analyse(post({ request: `Build an editing portal. ${grant}. ${equivalent}. ${scoped}.` })));
  expect(result.conflicts).toEqual([]);
  expect(result.requirements.filter(({ id }) => id === "decision-publish")).toEqual([
    expect.objectContaining({ status: "confirmed", evidence: [
      expect.objectContaining({ quote: grant }), expect.objectContaining({ quote: equivalent }),
    ] }),
  ]);
  expect(result.requirements.find(({ id }) => id === "decision-archive")?.status).toBe("confirmed");
});
