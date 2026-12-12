import { expect, it } from "vitest";
import { applyClarification, deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { analysisSchema, type Extraction, type Source } from "../lib/models";
import { createApi } from "../lib/server/api";
import { sealState } from "../lib/server/state";
import { shopAnswers, shopDeadline, shopExtraction, shopRequest } from "./clarification-fixtures";
import { extraction, quote } from "./fixtures";

const original: Source = { id: "request", text: shopRequest, kind: "request", questionId: null };
const start = () => initialSnapshot(shopExtraction, original);
const questionFor = (snapshot: ReturnType<typeof start>, category = "budget") => deriveAnalysis(snapshot).questions
  .find((question) => question.status === "open" && snapshot.requirements.some((row) => row.id === question.requirementId && row.category === category))!;
const answer = (snapshot: ReturnType<typeof start>, text: string, output: Extraction = extraction([]), category = "budget") => {
  const question = questionFor(snapshot, category);
  return applyClarification(snapshot, output, { id: `answer-${snapshot.clarifications.length + 1}`, kind: "clarification", text, questionId: question.id }, question);
};

it("resolves the plain-language production answer", () => {
  expect(answer(start(), shopAnswers[0]).clarifications.at(-1)?.outcome).toBe("resolved");
});

it("resolves the full replacement answer immediately after a fresh analysis", () => {
  expect(answer(start(), shopAnswers[2]).clarifications.at(-1)?.outcome).toBe("resolved");
});

const budgetSection = (snapshot: ReturnType<typeof start>) =>
  deriveAnalysis(snapshot).brief.markdown.split("## Budget\n\n")[1].split("\n##")[0].trim();

it.each([
  ["60000", "₹60,000"], ["60,000", "₹60,000"], ["₹60,000", "₹60,000"], ["60k", "₹60,000"],
  ["final budget is 60000", "₹60,000"], ["final project budget is 60000", "₹60,000"],
  ["The approved budget is ₹60,000.", "₹60,000"], ["₹60,000, not ₹85,000.", "₹60,000"],
  ["INR 60000.00", "INR 60000.00"], ["85,000", "₹85,000"], ["₹85k", "₹85,000"],
  ["Use ₹60,000 as the total budget. This replaces the ₹85,000 budget.", "₹60,000"],
  ["The final approved project budget is ₹60,000. This replaces the earlier budget of ₹85,000.", "₹60,000"],
])("uses the active value in %s", (text, value) => {
  const initial = start();
  const next = answer(initial, text);
  const row = next.requirements.find(({ category }) => category === "budget")!;
  expect(row.status).toBe("confirmed");
  expect(next.clarifications[0].outcome).toBe("resolved");
  expect(budgetSection(next)).toContain(value);
  expect(budgetSection(next)).not.toContain(value.includes("85") ? "₹60,000" : "₹85,000");
  expect(row.evidence.filter(({ sourceId }) => sourceId === "request")).toHaveLength(2);
  for (const span of row.evidence) expect(next.sources.find(({ id }) => id === span.sourceId)?.text.slice(span.start, span.end)).toBe(span.quote);
  const result = deriveAnalysis(next);
  expect(result.questions.find(({ requirementId }) => requirementId === row.id)?.status).toBe("resolved");
  expect(result.risks.some(({ requirementIds }) => requirementIds.includes(row.id))).toBe(false);
  expect(next.conflicts).toHaveLength(1);
  expect(deriveAnalysis(initial).readiness.percentage).toBeLessThan(result.readiness.percentage);
  expect(result.deliverables).toEqual(deriveAnalysis(initial).deliverables);
});

it.each([
  "Maybe ₹60,000.", "Either amount is fine.", "The budget could be ₹60,000 or ₹85,000.",
  "I will confirm the budget later.", "The earlier budget was ₹85,000.", "The budget is ₹60,000. Or ₹85,000.",
  "₹60,000 for hosting.", "The budget is ₹60,000 if the client approves.", "₹60,000, not ₹60,000.",
])("keeps %s open", (text) => {
  const question = questionFor(start());
  const key = question.requirementId.replace(/^decision-/, "");
  const output = extraction([{ key, status: "confirmed", category: "budget", description: "Budget",
    evidence: [quote(text.replace(/\.$/, ""), "answer-1")], intent: "required", needsReview: false, explanation: "", question: "" }]);
  const next = answer(start(), text, output);
  expect(next.requirements.find(({ category }) => category === "budget")?.status).toBe("unclear");
  expect(next.clarifications[0].outcome).toBe("open");
});

it("requires a clear currency when the source uses two different currencies", () => {
  const disputed = initialSnapshot(shopExtraction, { ...original, text: shopRequest.replace("₹85,000", "$85,000") });
  expect(answer(disputed, "60000").clarifications[0].outcome).toBe("open");
  expect(answer(disputed, "₹60,000").clarifications[0].outcome).toBe("resolved");
});

it("accepts an explicitly approved range and keeps a separate hosting allocation", () => {
  const next = answer(start(), "The approved budget range is ₹60,000–₹85,000. Hosting budget is ₹5,000.", extraction([{
    key: "hosting-cost", status: "confirmed", category: "budget", description: "Hosting budget",
    evidence: [quote("Hosting budget is ₹5,000", "answer-1")], intent: "required", needsReview: false, explanation: "", question: "",
  }]));
  expect(next.clarifications[0].outcome).toBe("resolved");
  expect(budgetSection(next)).toContain("₹60,000–₹85,000");
  expect(budgetSection(next)).toContain("₹5,000");
});

it("resolves the remaining deadline while preserving the active budget and prior source evidence", () => {
  const initial = answer(start(), shopAnswers[0]);
  const next = answer(initial, shopDeadline, extraction([]), "timeline");
  expect(next.clarifications.map(({ outcome }) => outcome)).toEqual(["resolved", "resolved"]);
  expect(next.conflicts).toEqual([]);
  expect(budgetSection(next)).toContain("₹60,000");
  const timeline = deriveAnalysis(next).brief.markdown.split("## Timeline\n\n")[1].split("\n##")[0];
  expect(timeline).toContain("28 February 2027");
  expect(timeline).not.toContain("15 February 2027");
  expect(next.requirements.find(({ category }) => category === "timeline")?.evidence.filter(({ sourceId }) => sourceId === "request")).toHaveLength(2);
});

it.each(["28 February 2027", "2027-02-28", "28 February 2027, not 15 February 2027."])(
  "accepts short unambiguous delivery answer %s", (text) => {
    const next = answer(start(), text, extraction([]), "timeline");
    expect(next.conflicts).toHaveLength(1);
    expect(next.clarifications[0].outcome).toBe("resolved");
  },
);

it("handles a targeted bare budget with an explicitly named delivery decision in one answer", () => {
  const next = answer(start(), "60000. The final delivery deadline is 28 February 2027.");
  expect(next.conflicts).toEqual([]);
  expect(next.resolved).toHaveLength(2);
});

it("distinguishes new contradictory evidence from a rephrased confirmation and resolves the reopened question", () => {
  const initial = answer(start(), "60k");
  const equivalent = answer(initial, "The final project budget is INR 60000.00.", extraction([]), "timeline");
  expect(equivalent.conflicts).toHaveLength(1);
  const changed = answer(equivalent, "The final budget is ₹85,000.", extraction([]), "timeline");
  expect(changed.clarifications.at(-1)?.outcome).toBe("conflict");
  expect(changed.conflicts).toHaveLength(2);
  expect(questionFor(changed).status).toBe("open");
  const resolved = answer(changed, "60k");
  expect(resolved.conflicts).toHaveLength(1);
  expect(resolved.resolved.filter(({ requirementId }) => requirementId === questionFor(changed).requirementId)).toHaveLength(1);
  expect(budgetSection(resolved)).toContain("₹60,000");
  expect(resolved.requirements.find(({ category }) => category === "budget")?.evidence.some(({ sourceId }) => sourceId === "answer-3")).toBe(true);
});

it("replays the exact three production answers, including the previously issued signed state", async () => {
  const initial = start();
  const question = questionFor(initial);
  const key = question.requirementId.replace(/^decision-/, "");
  const oldBudget = initial.conflicts.find(({ requirementIds }) => requirementIds.includes(question.requirementId))!;
  const secret = "local-test-secret";
  const attempts = shopAnswers.slice(0, 2).map((text, index) => ({
    id: `answer-${index + 1}`, kind: "clarification" as const, text, questionId: question.id,
    question: question.text, outcome: index === 0 ? "open" as const : "conflict" as const,
  }));
  const staleWarning = {
    id: "conflict-answer-2-0", requirementIds: ["decision-old-model-alias"], explanation: "Misread the second reply",
    evidence: [oldBudget.evidence[1], { sourceId: "answer-2", quote: "60000", occurrence: null, start: 24, end: 29 }],
  };
  expect(attempts[1].text.slice(24, 29)).toBe("60000");
  const legacy = { ...initial, sources: [...initial.sources, ...attempts],
    clarifications: attempts, conflicts: [...initial.conflicts, staleWarning] };

  let returned: Extraction = extraction([]);
  const api = createApi({ guard: () => {}, secret: () => secret, provider: () => ({ extract: async () => returned }) });
  const send = (state: string, text: string) => api.clarify(new Request("http://example.test/api/clarify", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state, questionId: question.id, answer: text }),
  }));

  let resolvedState = "";
  for (const [index, text] of shopAnswers.entries()) {
    const replyId = index === 2 ? "answer-3" : "answer-1";
    returned = index === 1 ? { ...extraction([]), isProjectRequest: false } : { ...extraction([]), conflicts: [{
      keys: [key], explanation: "Model mistakes a selected value for another conflict",
      evidence: [quote(oldBudget.evidence[1].quote), quote(index === 2 ? "₹60,000" : "60000", replyId)],
    }] };
    if (index === 2) returned.conflicts[0].evidence[1].occurrence = 0;
    const prior = index === 2 ? legacy : initial;
    const response = await send(sealState(prior, secret), text);
    expect(response.status).toBe(200);
    const result = analysisSchema.parse(await response.json());
    expect(result.conflicts).toHaveLength(1);
    expect(result.clarifications.at(-1)?.outcome).toBe("resolved");
    expect(result.sources[0].text).toBe(shopRequest);
    if (index === 0) {
      resolvedState = result.state;
      expect((await send(resolvedState, shopAnswers[1])).status).toBe(409);
    }
    if (index === 2) expect(result.clarifications.map(({ outcome }) => outcome)).toEqual(["open", "conflict", "resolved"]);
  }
});
