import type { AnalysisResult, Requirement } from "../lib/models";
import type { judgeCases } from "./judge-cases";

type Scenario = typeof judgeCases[number];
const cues = (row: Requirement) => [row.description, ...row.evidence.map(({ quote }) => quote)].join(" ");
const unresolved = (row: Requirement) => [cues(row), row.question].join(" ");
const compatibleFact = (expectedQuote: string, row: Requirement) => {
  const words = (value: string) => value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
  const expected = words(expectedQuote);
  return row.evidence.some(({ quote }) => {
    const value = words(quote);
    return Boolean(value && (expected.includes(value) || value.includes(expected)));
  });
};

export function evaluateJudgeCase(scenario: Scenario, result: AnalysisResult) {
  const confirmed = result.requirements.filter(({ status }) => status === "confirmed");
  const recognised = new Set<string>();
  const missedFacts = scenario.facts.flatMap(([label, , quote, cue, excluded]) => {
    const matches = confirmed.filter((row) => cue.test(cues(row)) && compatibleFact(quote, row) &&
      (row.intent === "excluded") === Boolean(excluded));
    matches.forEach(({ id }) => recognised.add(id));
    return matches.length ? [] : [label];
  });
  const coverage = (status: "unclear" | "missing") => (scenario[status] ?? []).flatMap(([label, , cue]) =>
    result.requirements.some((row) => row.status === status && cue.test(unresolved(row))) ||
    (status === "missing" && result.questions.some(({ text, status }) => status === "open" && cue.test(text))) ? [] : [label]);
  const spans = [...result.requirements, ...result.conflicts].flatMap(({ evidence }) => evidence);
  const open = result.questions.filter(({ status }) => status === "open");
  return {
    id: scenario.id,
    confirmed: [recognised.size, confirmed.length],
    recall: [scenario.facts.length - missedFacts.length, scenario.facts.length],
    unclear: [(scenario.unclear?.length ?? 0) - coverage("unclear").length, scenario.unclear?.length ?? 0],
    missing: [(scenario.missing?.length ?? 0) - coverage("missing").length, scenario.missing?.length ?? 0],
    exact: [spans.filter(({ sourceId, start, end, quote }) =>
      result.sources.find(({ id }) => id === sourceId)?.text.slice(start, end) === quote).length, spans.length],
    exclusions: [scenario.facts.filter(([label, , , , excluded]) => excluded && !missedFacts.includes(label)).length,
      scenario.facts.filter(([, , , , excluded]) => excluded).length],
    questionsMatched: [open.filter(({ text }) => [...scenario.unclear ?? [], ...scenario.missing ?? []]
      .some(([, , cue]) => cue.test(text))).length, open.length],
    missedFacts, missedUnclear: coverage("unclear"), missedMissing: coverage("missing"),
    unmatchedConfirmed: confirmed.filter(({ id }) => !recognised.has(id)).map(({ description, evidence }) =>
      ({ description, quotes: evidence.map(({ quote }) => quote) })),
  };
}
