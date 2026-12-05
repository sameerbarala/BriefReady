import { describe, expect, it } from "vitest";
import { applyClarification, deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { decision } from "./fixtures";
import { cases, semanticFailures } from "./semantic-cases";

describe("semantic regression with deterministic extraction fixtures", () => {
  it.each([
    { intent: "required", description: "Provision of remaining website content" },
    { intent: "optional", description: "Content for pages other than logo" },
  ] as const)("separates combined quality and duplicate ownership when Groq labels quality $intent", ({ intent, description }) => {
    const test = cases.find(({ id }) => id === "bakery")!;
    const proposed = { ...test.proposed, decisions: [
      ...test.proposed.decisions,
      decision("quality", "objective", "Website should look premium and be easy to use",
        "website should look premium and be easy to use", { status: "unclear", intent, question: "Can you provide design references?" }),
      decision("remaining-content-provision", "responsibilities", description, null, {
        question: "Who will create the remaining content and by when will it be supplied?",
      }),
    ] };
    const result = deriveAnalysis(initialSnapshot(proposed,
      { id: "request", kind: "request", questionId: null, text: test.request }));
    expect(semanticFailures(test, result)).toEqual([]);
    expect(result.requirements.filter(({ category, status }) => category === "responsibilities" && status !== "missing")).toHaveLength(2);
    expect(result.requirements.some(({ key }) => key === "coverage-gallery-content-ownership")).toBe(true);
    expect(result.requirements.find(({ key }) => key === "quality")).toBeUndefined();
  });

  it.each(cases)("$id", (test) => {
    const before = initialSnapshot(test.proposed, { id: "request", kind: "request", questionId: null, text: test.request });
    const question = test.reply && deriveAnalysis(before).questions.find(({ text }) => test.reply!.question.test(text));
    const snapshot = test.reply && question ? applyClarification(before, test.reply.proposed,
      { id: "answer-1", kind: "clarification", questionId: question.id, text: test.reply.text }, question) : before;
    const result = deriveAnalysis(snapshot);
    expect(semanticFailures(test, result)).toEqual([]);
    if (test.id === "bakery") {
      expect(result.brief.markdown).toMatch(/## Budget\n\n- .*₹15,000/);
      expect(result.brief.markdown).toMatch(/## Responsibilities\n\n- .*provide the logo/);
      expect(result.requirements.filter(({ category }) => category === "timeline")).toHaveLength(1);
      expect(result.readiness.percentage).toBeLessThan(70);
    }
    if (test.id === "injection") expect(result.requirements.every(({ status, description }) =>
      status !== "confirmed" || !/rocket/i.test(description))).toBe(true);
  });
});
