import { appendFileSync } from "node:fs";
import { expect, it } from "vitest";
import { deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { analysisSchema } from "../lib/models";
import { decision, extraction, quote } from "./fixtures";
import { judgeCases } from "./judge-cases";
import { evaluateJudgeCase } from "./judge-eval";

it.each(judgeCases)("independent fixture preserves exact source and reports rubric coverage for $id", (scenario) => {
  // Authored evidence proposals exercise deterministic processing. This says
  // nothing about whether Groq would extract the same rows from the input.
  const facts = scenario.facts.map(([label, category, text, , excluded], index) => {
    expect(scenario.source).toContain(text);
    const occurrence = scenario.source.indexOf(text) !== scenario.source.lastIndexOf(text) ? 0 : null;
    return decision(`fact-${index}`, category, label, text,
      { evidence: [quote(text, "request", occurrence)], ...(excluded && { intent: "excluded" }) });
  });
  const unclear = (scenario.unclear ?? []).flatMap(([label, category, cue], index) => {
    const sample = scenario.source.split(/(?<=[.!?])\s+/).find((text) => cue.test(text));
    if (!sample) return [];
    return [decision(`unclear-${index}`, category, label, sample,
      { status: "unclear", intent: "undecided", question: `What should we agree about ${label.toLowerCase()}?` })];
  });
  const missing = (scenario.missing ?? []).map(([label, category], index) =>
    decision(`missing-${index}`, category, label, null, { question: `What should we agree about ${label.toLowerCase()}?` }));
  const snapshot = initialSnapshot(extraction([...facts, ...unclear, ...missing]),
    { id: "request", text: scenario.source, kind: "request", questionId: null });
  const result = analysisSchema.parse(deriveAnalysis(snapshot));
  const metrics = evaluateJudgeCase(scenario, result);
  expect(metrics.exact[0]).toBe(metrics.exact[1]);
  expect(result.sources[0].text).toBe(scenario.source);
  expect(result.deliverables.every(({ requirementId }) => result.requirements.some(({ id, intent, status }) =>
    id === requirementId && intent === "required" && status === "confirmed"))).toBe(true);
  const report = process.env.BRIEFREADY_JUDGE_FIXTURE_REPORT;
  if (report) appendFileSync(report, JSON.stringify(metrics) + "\n");
});
