import { describe, expect, it } from "vitest";
import { deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { decisionTopic } from "../lib/decisions";
import { analysisSchema, type AnalysisResult, type Extraction, type Source } from "../lib/models";
import { createApi } from "../lib/server/api";
import { decision, extraction, quote } from "./fixtures";

const travelRequest = "Build a six-page website for my travel agency with a booking enquiry form and destination gallery. The final project budget is ₹25,000. The final project budget is ₹40,000. The completed website must be delivered by 10 January 2027. The final delivery date is 25 January 2027. I will provide all destination photographs.";
const distinctMilestones = "Build a scheduling portal. Design approval is due 4 January 2027. Development must be completed by 10 January 2027. Testing must finish by 15 January 2027. Final delivery is 20 January 2027, and public launch is 25 January 2027.";
const travelAnswer = "The final project budget is ₹40,000. The final delivery date is 25 January 2027.";
const ownBudget = "The final project budget is ₹25,000";
const otherBudget = "The final project budget is ₹40,000";
const firstDelivery = "The completed website must be delivered by 10 January 2027";
const lastDelivery = "The final delivery date is 25 January 2027";
const site = decision("site", "deliverables", "Six-page website", "six-page website");
const travelRows = [
  site, decision("form", "features", "Booking enquiry form", "booking enquiry form"),
  decision("gallery", "features", "Destination gallery", "destination gallery"),
  decision("photo", "responsibilities", "Client-supplied destination photos", "I will provide all destination photographs"),
];
const budgets = [decision("budget-a", "budget", "First estimate", "₹25,000"), decision("budget-b", "budget", "Final budget", "₹40,000")];
const deadlines = [decision("date-a", "timeline", "Delivery date", "10 January 2027"), decision("date-b", "timeline", "Final handoff date", "25 January 2027")];
const source = (text: string): Source => ({ id: "request", kind: "request", text, questionId: null });
const resultFor = (text: string, decisions: Extraction["decisions"], conflicts: Extraction["conflicts"] = []) =>
  deriveAnalysis(initialSnapshot({ ...extraction(decisions), conflicts }, source(text)));
const section = (result: AnalysisResult, name: string) => result.brief.markdown.split(`## ${name}\n\n`)[1].split("\n## ")[0].trim();

function expectExactEvidence(result: AnalysisResult) {
  for (const { evidence } of [...result.requirements, ...result.conflicts]) {
    for (const span of evidence) {
      expect(result.sources.find(({ id }) => id === span.sourceId)?.text.slice(span.start, span.end)).toBe(span.quote);
    }
  }
}

function expectTravelDisputes(result: AnalysisResult) {
  expect(result.requirements.filter(({ status, category }) => status === "confirmed" && ["budget", "timeline"].includes(category))).toEqual([]);
  expect(result.conflicts).toHaveLength(2);
  for (const [category, values] of [["budget", [ownBudget, otherBudget]], ["timeline", [firstDelivery, lastDelivery]]] as const) {
    const rows = result.requirements.filter((row) => row.category === category);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("unclear");
    expect(rows[0].evidence.map(({ quote }) => quote)).toEqual(values);
    expect(result.questions.filter(({ requirementId }) => requirementId === rows[0].id)).toEqual([
      expect.objectContaining({ status: "open", priority: "high" }),
    ]);
    expect(result.risks.filter(({ requirementIds }) => requirementIds.includes(rows[0].id))).toEqual([
      expect.objectContaining({ severity: "high" }),
    ]);
  }
  expect(section(result, "Timeline")).toBe("To be confirmed.");
  expect(section(result, "Budget")).toBe("To be confirmed.");
  expect(result.readiness).toMatchObject({ confirmed: 4, unclear: 2 });
  expectExactEvidence(result);
}

describe("source-grounded project totals and milestones", () => {
  it.each([
    ["the reported split between confirmed and unclear", [budgets[0], { ...budgets[1], status: "unclear" as const }, deadlines[0]]],
    ["one value omitted in each conflict", [budgets[0], deadlines[0]]],
    ["every disputed value confirmed", [...budgets, ...deadlines]],
    ["all disputed values omitted", []],
    ["misclassified values", [{ ...budgets[0], category: "constraints" as const }, { ...deadlines[0], category: "deliverables" as const }]],
  ])("keeps both travel disputes open with %s", (_, rows) => {
    expectTravelDisputes(resultFor(travelRequest, [...travelRows, ...rows]));
  });

  it("does not duplicate a conflict already identified by the model", () => {
    const result = resultFor(travelRequest, [...travelRows, ...budgets, ...deadlines], [
      { keys: budgets.map(({ key }) => key), explanation: "Different amounts", evidence: [quote(ownBudget), quote(otherBudget)] },
      { keys: deadlines.map(({ key }) => key), explanation: "Different dates", evidence: [quote(firstDelivery), quote(lastDelivery)] },
    ]);
    expectTravelDisputes(result);
  });

  it.each([
    ["Build a site. The final project budget is ₹25,000. The final project budget is ₹40,000.", "budget", budgets[0]],
    ["Build a site. Final delivery is 10 January 2027. Final delivery is 25 January 2027.", "timeline", deadlines[0]],
  ])("isolates one dispute in %s", (text, category, row) => {
    const result = resultFor(text, [row]);
    expect(result.conflicts).toHaveLength(1);
    expect(result.requirements.find((item) => item.category === category)?.status).toBe("unclear");
    expectExactEvidence(result);
  });

  it.each([
    "The budget range is ₹25,000–₹40,000.",
    "The project budget is ₹25,000 to ₹40,000.",
    "The project budget is between ₹25,000 and ₹40,000.",
    "The total project budget is ₹50,000. The hosting budget is ₹5,000.",
    "The total project budget is ₹50,000, including ₹5,000 for hosting.",
    "The total project budget is ₹50,000 and the hosting budget is ₹5,000.",
    "The final project budget is ₹40,000. The final project budget is INR 40000.00.",
  ])("preserves ranges, equivalents and allocations in %s", (text) => {
    expect(resultFor("Build a site. " + text, []).conflicts).toEqual([]);
  });

  it("does not let a model conflict conflate an allocation, range or distinct milestone", () => {
    const text = "Build a site. Total budget is ₹50,000. Hosting budget is ₹5,000.";
    const rows = [
      decision("total", "budget", "Total budget", "Total budget is ₹50,000"),
      decision("hosting", "budget", "Hosting budget", "Hosting budget is ₹5,000"),
    ];
    const budget = resultFor(text, rows, [{
      keys: ["total", "hosting"], explanation: "Different amounts",
      evidence: [quote("Total budget is ₹50,000"), quote("Hosting budget is ₹5,000")],
    }]);
    expect(budget.conflicts).toEqual([]);
    expect(budget.requirements.filter(({ category, status }) => category === "budget" && status === "confirmed")).toHaveLength(2);
    const dates = [decision("design", "timeline", "Design approval date", "4 January 2027"),
      decision("release", "timeline", "Public launch date", "25 January 2027")];
    const result = resultFor(distinctMilestones, dates, [{
      keys: ["design", "release"], explanation: "Conflicting schedule", evidence: [quote("4 January 2027"), quote("25 January 2027")],
    }]);
    expect(result.conflicts).toEqual([]);
    expect(result.requirements.filter(({ category }) => category === "timeline").map((row) => decisionTopic(row)?.id))
      .toEqual(expect.arrayContaining(["design-approval", "development-completion", "testing", "delivery", "launch"]));
    expect(result.requirements.filter(({ category }) => category === "timeline")).toHaveLength(5);
    expectExactEvidence(result);
  });

  it.each([
    ["The initial project budget is ₹25,000. The project budget is revised to ₹40,000.", "Budget", "₹25,000", "₹40,000", budgets],
    ["The initial project budget of ₹25,000 was explicitly revised to ₹40,000.", "Budget", "₹25,000", "₹40,000", budgets],
    ["The project budget ₹25,000 revised to ₹40,000.", "Budget", "₹25,000", "₹40,000", budgets],
    ["The project budget was revised from ₹25,000 to ₹40,000.", "Budget", "₹25,000", "₹40,000", budgets],
    ["The deadline is 10 January 2027. The delivery deadline has moved to 25 January 2027.", "Timeline", "10 January 2027", "25 January 2027", deadlines],
    ["The final delivery date of 10 January 2027 moved to 25 January 2027.", "Timeline", "10 January 2027", "25 January 2027", deadlines],
    ["The final delivery date is revised from 10 January 2027 to 25 January 2027.", "Timeline", "10 January 2027", "25 January 2027", deadlines],
  ])("retains history for an explicit correction: %s", (text, heading, before, after, rows) => {
    const result = resultFor("Build a site. " + text, rows);
    expect(result.conflicts).toEqual([]);
    const updated = result.requirements.filter(({ category }) => category === heading.toLowerCase());
    expect(updated).toHaveLength(1);
    expect(updated[0].status).toBe("confirmed");
    expect(updated[0].evidence.some(({ quote }) => quote.includes(before))).toBe(true);
    expect(section(result, heading)).toContain(after);
    expect(section(result, heading)).not.toContain(before);
    expectExactEvidence(result);
  });

  it("keeps distinct disputes separate when the model puts multiple milestones in one row", () => {
    const text = "Build a portal. Final delivery is 10 January 2027. Final delivery is 25 January 2027. Public launch is 27 January 2027. Public launch is 30 January 2027.";
    const mixed = decision("mixed", "timeline", "Delivery and launch schedule", null, {
      status: "confirmed", evidence: [quote("10 January 2027"), quote("27 January 2027")],
    });
    const result = resultFor(text, [mixed]);
    const timeline = result.requirements.filter(({ category }) => category === "timeline");
    expect(timeline).toHaveLength(2);
    expect(new Set(timeline.map(({ id }) => id)).size).toBe(2);
    expect(result.conflicts).toHaveLength(2);
    expectExactEvidence(result);
  });

  it("finds conflicting totals even when one total also names an included allocation", () => {
    const text = "Build a site. Total budget is ₹50,000, including a hosting budget of ₹5,000. Final project budget is ₹65,000.";
    const result = resultFor(text, []);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].evidence.map(({ quote }) => quote)).toEqual([
      "Total budget is ₹50,000, including a hosting budget of ₹5,000", "Final project budget is ₹65,000",
    ]);
  });

  it("keeps both values in a two-value alternative and ignores unrelated dates", () => {
    const result = resultFor("Build a site. Final delivery is 10 January 2027 or 25 January 2027. The client completed another project on 2 January 2027.", []);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].evidence.map(({ quote }) => quote)).toEqual(["Final delivery is 10 January 2027 or 25 January 2027"]);
  });

  it("does not turn a model-omitted project budget into a confirmation", () => {
    const result = resultFor("Build a site. The project budget is ₹50,000.", []);
    expect(result.requirements.find(({ category }) => category === "budget")).toMatchObject({ status: "unclear" });
    expect(section(result, "Budget")).toBe("To be confirmed.");
  });
});

describe("signed conflict clarification", () => {
  const post = (body: object) => new Request("http://example.test/api", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

  async function run(answer: string, patch: Extraction) {
    const queue = [extraction([...travelRows, budgets[0], deadlines[0]]), patch];
    const api = createApi({ guard: () => {}, secret: () => "fixture-secret",
      provider: () => ({ extract: async () => queue.shift()! }) });
    const initial = analysisSchema.parse(await (await api.analyse(post({ request: travelRequest }))).json());
    const question = initial.questions.find(({ requirementId }) =>
      initial.requirements.find(({ id }) => id === requirementId)?.category === "budget")!;
    const response = await api.clarify(post({ state: initial.state, questionId: question.id, answer }));
    expect(response.status).toBe(200);
    return { initial, updated: analysisSchema.parse(await response.json()), question };
  }

  it("can settle both conflicts in one answer even when extraction omits the patch", async () => {
    const { initial, updated } = await run(travelAnswer, extraction([]));
    expect(updated.conflicts).toEqual([]);
    const resolved = updated.requirements.filter(({ category }) => ["budget", "timeline"].includes(category));
    expect(resolved).toHaveLength(2);
    expect(resolved.every(({ status, evidence }) => status === "confirmed" && evidence[0].sourceId === "answer-1" &&
      evidence.filter(({ sourceId }) => sourceId === "request").length === 2)).toBe(true);
    expect(updated.questions.filter(({ status }) => status === "resolved")).toHaveLength(2);
    expect(updated.risks.some(({ requirementIds }) => resolved.some(({ id }) => requirementIds.includes(id)))).toBe(false);
    expect(updated.requirements.filter(({ status }) => status === "confirmed")).toHaveLength(initial.readiness.confirmed + 2);
    expect(updated.readiness.percentage).toBeGreaterThan(initial.readiness.percentage);
    expect(updated.deliverables).toEqual(initial.deliverables);
    expect(updated.sources[0]).toEqual(initial.sources[0]);
    expect(section(updated, "Budget")).toContain("₹40,000");
    expect(section(updated, "Budget")).not.toContain("₹25,000");
    expect(section(updated, "Timeline")).toContain("25 January 2027");
    expect(section(updated, "Timeline")).not.toContain("10 January 2027");
    expect(section(updated, "Unresolved decisions")).not.toContain("Review conflicting wording");
    expectExactEvidence(updated);
  });

  it.each(["The final budget could be ₹40,000.", "The final budget is ₹25,000 or ₹40,000.",
    "The final budget of ₹40,000 is unconfirmed.", "Please confirm ₹40,000.", "₹40,000 for hosting."])(
    "does not resolve or create an alias for an ambiguous answer: %s", async (answer) => {
      const { updated, question } = await run(answer, extraction([
        decision("new-budget-key", "budget", "Project budget", null, {
          status: "confirmed", intent: "required", evidence: [quote("₹40,000", "answer-1")],
        }),
      ]));
      expect(updated.conflicts).toHaveLength(2);
      expect(updated.requirements.some(({ category, status }) => category === "budget" && status === "confirmed")).toBe(false);
      expect(updated.questions.find(({ id }) => id === question.id)?.status).toBe("open");
    },
  );
});

describe("expected quality", () => {
  it("combines expected modern and premium appearance while keeping usability and an optional feature separate", () => {
    const text = "Build a modern website. The website should look premium and be easy to use. A mailing list is optional.";
    const result = resultFor(text, [
      decision("site", "scope", "Modern website", "modern website"),
      decision("modern", "design", "Modern style", "modern", { status: "unclear" }),
      decision("premium", "design", "Premium visual appearance", "look premium", { status: "unclear", intent: "optional", needsReview: true }),
      decision("usability", "design", "Ease-of-use expectations", "be easy to use", { status: "unclear", intent: "optional" }),
      decision("mailing", "features", "Mailing list", "A mailing list is optional", { status: "unclear", intent: "optional" }),
    ]);
    const design = result.requirements.filter(({ category }) => category === "design");
    expect(design).toHaveLength(1);
    expect(design[0]).toMatchObject({ status: "unclear", intent: "required" });
    expect(design[0].evidence.map(({ quote }) => quote)).toEqual(["modern", "look premium"]);
    expect(result.requirements.find(({ key }) => key === "usability")).toMatchObject({ category: "acceptance", status: "unclear", intent: "required" });
    expect(result.requirements.find(({ key }) => key === "mailing")).toMatchObject({ status: "confirmed", intent: "optional" });
    expectExactEvidence(result);
  });

  it("keeps named surfaces distinct and does not upgrade genuinely optional design work", () => {
    const text = "Build a website. The homepage should look modern. The checkout should look premium. Dark mode is optional.";
    const result = resultFor(text, [
      decision("homepage", "design", "Modern homepage", "look modern", { status: "unclear", intent: "optional" }),
      decision("checkout", "design", "Premium checkout", "look premium", { status: "unclear", intent: "optional" }),
      decision("dark-mode", "design", "Dark mode", "Dark mode is optional", { status: "unclear", intent: "optional" }),
    ]);
    expect(result.requirements.filter(({ category }) => category === "design")).toHaveLength(3);
    expect(result.requirements.find(({ key }) => key === "dark-mode")?.intent).toBe("optional");
  });
});
