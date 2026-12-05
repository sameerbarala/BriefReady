import { describe, expect, it } from "vitest";
import { applyClarification, deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { decisionTopic, plainDescription } from "../lib/decisions";
import type { Source } from "../lib/models";
import { createApi } from "../lib/server/api";
import { decision, extraction, quote } from "./fixtures";

const original: Source = { id: "request", kind: "request", questionId: null,
  text: "Build the Saffron Maps portal ASAP. Design approval and development completion happen ahead of the public launch." };
const portal = decision("portal", "deliverables", "Saffron Maps portal", "Build the Saffron Maps portal");
const delivery = decision("delivery", "timeline", "EXACT DELIVERY DATE", "ASAP",
  { status: "unclear", question: "What is the target completion date for the portal?" });
const alias = decision("urgent", "timeline", "Completion as soon as possible", null,
  { question: "What calendar date should the final work be delivered by?" });
const separate = [
  decision("signoff", "timeline", "Design approval date", null, { question: "When do we approve the design?" }),
  decision("development", "timeline", "Development completion date", null, { question: "When will development finish?" }),
  decision("launch", "timeline", "Public launch date", null, { question: "When does the service go live?" }),
];
const baseline = () => initialSnapshot(extraction([portal, delivery, alias, ...separate]), original);
const target = (prior = baseline()) => deriveAnalysis(prior).questions.find(({ requirementId }) => requirementId === "decision-delivery")!;
const reply = (text: string): Source => ({ id: "answer-1", kind: "clarification", questionId: target().id, text });
const patch = (text: string, key = "other-delivery-wording") => extraction([
  decision(key, "timeline", "Final hand-off date", null,
    { status: "confirmed", intent: "required", evidence: [quote(text, "answer-1")] }),
]);
const ofDelivery = (row: Parameters<typeof decisionTopic>[0]) => decisionTopic(row)?.id === "delivery";

describe("independent decision and clarification regressions", () => {
  it("canonicalises differently labelled classifications ahead of risks, questions and readiness", () => {
    const result = deriveAnalysis(baseline());
    const singly = deriveAnalysis(initialSnapshot(extraction([portal, delivery, ...separate]), original));
    expect(result.requirements.filter(ofDelivery)).toHaveLength(1);
    expect(result.risks.filter(({ title }) => /delivery date/i.test(title))).toHaveLength(1);
    expect(result.questions.filter(({ requirementId }) => requirementId === "decision-delivery")).toHaveLength(1);
    expect(result.requirements.some(({ key }) => key === "urgent")).toBe(false);
    expect(result.readiness).toEqual(singly.readiness);
    expect(result.requirements.filter(({ category }) => category === "timeline").map(({ key }) => key))
      .toEqual(["delivery", "signoff", "development", "launch"]);
  });

  it("resolves a provider alias and folds legacy signed decisions while retaining other milestones", () => {
    const prior = baseline();
    const legacy = { ...prior, requirements: [...prior.requirements, {
      ...alias, id: "decision-urgent", reviewReason: null, evidence: [],
    }] };
    const answer = reply("The portal must be completed and delivered by 20 December 2026.");
    const result = deriveAnalysis(applyClarification(legacy, patch("delivered by 20 December 2026"), answer, target()));
    const row = result.requirements.filter(ofDelivery);
    expect(row).toHaveLength(1);
    expect(row[0]).toMatchObject({ status: "confirmed", id: "decision-delivery" });
    expect(row[0].evidence.map(({ quote }) => quote)).toEqual(["delivered by 20 December 2026", "ASAP"]);
    expect(result.sources[0]).toEqual(original);
    expect(result.sources[1]).toEqual(answer);
    expect(result.questions.find(({ id }) => id === target().id)?.status).toBe("resolved");
    expect(result.questions.filter(({ status, requirementId }) => status === "open" &&
      separate.some(({ key }) => requirementId === `decision-${key}`))).toHaveLength(3);
    expect(result.risks.some(({ title }) => /delivery date/i.test(title))).toBe(false);
    expect(result.readiness.percentage).toBeGreaterThan(deriveAnalysis(prior).readiness.percentage);
    expect(result.brief.markdown).toContain("## Timeline\n\n- delivered by 20 December 2026");
    expect(result.brief.markdown).not.toContain("20 December 2026 / ASAP");
  });

  it("keeps two conflicting dates open even if the provider quotes just one", () => {
    const answer = reply("Final delivery is 20 December 2026 or 22 December 2026.");
    const result = deriveAnalysis(applyClarification(baseline(), patch("20 December 2026"), answer, target()));
    expect(result.clarifications[0].outcome).toBe("conflict");
    expect(result.requirements.filter(ofDelivery)[0].status).toBe("unclear");
    expect(result.conflicts[0].evidence.map(({ quote }) => quote)).toEqual(["ASAP", "20 December 2026", "22 December 2026"]);
    expect(result.questions.find(({ id }) => id === target().id)?.status).toBe("open");
  });

  it("does not treat a launch date or a month without a day as a confirmed delivery date", () => {
    for (const text of ["Launch on 20 December 2026", "December 2026"]) {
      const after = applyClarification(baseline(), patch(text, "delivery"), reply(text), target());
      expect(after.requirements.find(ofDelivery)?.status).toBe("unclear");
    }
  });

  it("keeps new scope separate after a budget answer and reviews a later date reversal with a different key", () => {
    const prior = baseline();
    const confirmedDate = reply("Deliver by 20 December 2026.");
    const after = applyClarification(prior, patch("Deliver by 20 December 2026"), confirmedDate, target());
    const budget = deriveAnalysis(after).questions.find(({ text }) => /budget/i.test(text))!;
    const revised = { ...reply("Deliver by 22 December 2026. The budget is £3,000. Add a printed handbook."), id: "answer-2", questionId: budget.id };
    const output = extraction([
      decision("revised-deadline", "timeline", "Delivery schedule", null, {
        status: "confirmed", intent: "required", evidence: [quote("Deliver by 22 December 2026", revised.id)] }),
      decision(budget.requirementId.replace("decision-", ""), "budget", "Budget", null, {
        status: "confirmed", intent: "required", evidence: [quote("The budget is £3,000", revised.id)] }),
      decision("handbook", "deliverables", "Printed handbook", null, {
        status: "confirmed", intent: "required", evidence: [quote("Add a printed handbook", revised.id)] }),
    ]);
    const result = deriveAnalysis(applyClarification(after, output, revised, budget));
    expect(result.clarifications.map(({ outcome }) => outcome)).toEqual(["resolved", "conflict"]);
    expect(result.requirements.filter(ofDelivery)[0].status).toBe("unclear");
    expect(result.questions.find(({ id }) => id === budget.id)?.status).toBe("resolved");
    expect(result.deliverables.map(({ description }) => description)).toContain("Add a printed handbook");
    expect(result.brief.markdown).toContain("The budget is £3,000");
  });

  it("uses distinct explanations and plain labels without changing source spelling", () => {
    const text = "Create a Wi-Fi setup guide. Make it easy to use. The remaining content can be decided later.";
    const result = deriveAnalysis(initialSnapshot(extraction([
      decision("guide", "deliverables", "Wi-Fi setup guide", "Create a Wi-Fi setup guide"),
      decision("acceptance", "acceptance", "ACCEPTANCE CRITERIA", null, { question: "What checks mark the work complete?" }),
      decision("usability", "design", "ease-of-use expectations", "easy to use", { status: "unclear" }),
    ]), { ...original, text }));
    const ease = result.risks.find(({ title }) => /ease.of.use/i.test(title))!;
    const acceptance = result.risks.find(({ title }) => /· Acceptance criteria$/i.test(title))!;
    expect(ease.explanation).toContain("user tasks");
    expect(result.requirements.filter(({ evidence }) => evidence.some(({ quote }) => quote === "easy to use")).map(({ category }) => category))
      .toEqual(["acceptance"]);
    expect(ease.explanation).not.toBe(acceptance.explanation);
    expect(result.requirements.map(plainDescription)).toContain("Remaining content responsibilities");
    expect(result.brief.markdown).toContain("Create a Wi-Fi setup guide");
    expect(result.sources[0].text).toBe(text);
  });

  it("does not send an identical open answer upstream twice from the latest signed result", async () => {
    let calls = 0;
    const api = createApi({ secret: () => "decision-audit", guard: () => {}, provider: () => ({
      extract: async () => ++calls === 1 ? extraction([portal, delivery, alias]) : extraction([]),
    }) });
    const request = (body: object) => new Request("http://localhost/api", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const analysis = await (await api.analyse(request({ request: original.text }))).json();
    const answer = { questionId: target().id, answer: "We will decide later." };
    const first = await (await api.clarify(request({ ...answer, state: analysis.state }))).json();
    const second = await (await api.clarify(request({ ...answer, state: first.state }))).json();
    expect(second.clarifications).toEqual(first.clarifications);
    expect(second.sources).toEqual(first.sources);
    expect(calls).toBe(2);
  });

  it("keeps an unsupported numerical claim out of the confirmed brief and checklist", () => {
    const result = deriveAnalysis(initialSnapshot(extraction([
      decision("accounts", "features", "Add 20 accounts", "Add 120 accounts"),
    ]), { ...original, text: "Add 120 accounts." }));
    expect(result.requirements[0].status).toBe("unclear");
    expect(result.deliverables).toEqual([]);
    expect(result.brief.markdown).toContain("## Confirmed requirements\n\nTo be confirmed.");
  });
});

describe("independent grounding defects", () => {
  it("preserves ordinary explicit exclusions and clarifies a threshold without a value", () => {
    const text = "Build a reporting app. We won't include social sharing. Exclude calibration data. Highlight unexpectedly high values.";
    const result = deriveAnalysis(initialSnapshot(extraction([
      decision("app", "deliverables", "Reporting app", "Build a reporting app"),
      decision("sharing", "scope", "Social sharing", "We won't include social sharing", { intent: "excluded" }),
      decision("calibration", "scope", "Calibration data", "Exclude calibration data"),
      decision("alert", "features", "Unexpectedly high values", "Highlight unexpectedly high values"),
    ]), { ...original, text }));
    expect(result.requirements.filter(({ status, intent }) => status === "confirmed" && intent === "excluded")
      .map(({ key }) => key)).toEqual(["sharing", "calibration"]);
    expect(result.requirements.find(({ key }) => key === "alert")?.status).toBe("unclear");
    expect(result.deliverables.map(({ description }) => description)).toEqual(["Build a reporting app"]);
  });

  it("rejects a clipped conditional feature and preserves a negative date limit", () => {
    const text = "Create a library tool. If the committee approves, add an XML export. Deliver no later than 12 March 2027.";
    const result = deriveAnalysis(initialSnapshot(extraction([
      decision("tool", "deliverables", "Library tool", "Create a library tool"),
      decision("export", "features", "XML export", "add an XML export"),
      decision("deadline", "timeline", "Delivery date", "Deliver no later than 12 March 2027"),
    ]), { ...original, text }));
    expect(result.requirements.find(({ key }) => key === "export")?.status).toBe("unclear");
    expect(result.requirements.find(({ key }) => key === "deadline")?.status).toBe("confirmed");
    expect(result.deliverables.map(({ description }) => description)).toEqual(["Create a library tool"]);
  });

  it("flags incompatible total budgets and preserves a distinct support fee", () => {
    const text = "Build a report. The total project budget is $2,500. The total project budget is $4,000. Support costs $100 per month.";
    const result = deriveAnalysis(initialSnapshot(extraction([
      decision("report", "deliverables", "Report", "Build a report"),
      decision("estimate-a", "budget", "Initial total", "The total project budget is $2,500"),
      decision("estimate-b", "budget", "Second total", "The total project budget is $4,000"),
      decision("support", "budget", "Ongoing support fee", "Support costs $100 per month"),
    ]), { ...original, text }));
    expect(result.conflicts[0].explanation).toContain("different amounts");
    expect(result.requirements.filter(({ category, status }) => category === "budget" && status === "confirmed").map(({ key }) => key)).toEqual(["support"]);
    expect(result.brief.markdown).toContain("## Budget\n\n- Support costs $100 per month");
  });
});

it.each([
  "What premium look do you envision (e.g., colours, fonts, imagery)?",
  "What visual style or color preferences do you have for the premium look?",
])("treats visual suggestions as guidance in %s", (question) => {
  const text = "Build a modern website with a photo gallery. The website should look premium.";
  const result = deriveAnalysis(initialSnapshot(extraction([
    decision("site", "deliverables", "website", "website"),
    decision("gallery", "features", "photo gallery", "photo gallery"),
    decision("appearance", "design", "premium visual appearance", "look premium", {
      status: "unclear", question,
    }),
  ]), { ...original, text }));
  const design = result.requirements.filter(({ category }) => category === "design");
  expect(design).toHaveLength(1);
  expect(design[0].evidence.map(({ quote }) => quote)).toEqual(["modern", "look premium"]);
  expect(plainDescription(result.requirements.find(({ key }) => key === "appearance")!)).toContain("Visual direction");
  expect(plainDescription({ ...design[0], status: "confirmed", description: "client uses iOS and Wi-Fi" }))
    .toBe("Client uses iOS and Wi-Fi");
  expect(plainDescription({ ...design[0], status: "confirmed", description: "iPhone view" })).toBe("iPhone view");
});
