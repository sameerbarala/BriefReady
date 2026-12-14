import { deriveAnalysis, type AnalysisSnapshot } from "./analysis";
import { exactSpan } from "./coverage";
import { sameCommitment } from "./commitment-answer";
import { adjudicableCommitment, respectsBudgetCeiling, sourceConflict } from "./commitments";
import { sameSpan } from "./commitment-evidence";
import { combineEvidence, dateMentions, datesDisagree, decisionTopic } from "./decisions";
import { isSemanticallyRejected, type ClientQuestion, type Conflict, type Requirement, type Source } from "./models";

function alternatives(snapshot: AnalysisSnapshot, conflict: Conflict, row: Requirement) {
  if (!conflict.id.startsWith(sourceConflict) || conflict.requirementIds.length !== 1) return [];
  if (conflict.priorCommitment && !canRevise(conflict.priorCommitment, snapshot)) return [];
  return conflict.evidence.flatMap((span, index) => {
    const parsed = adjudicableCommitment(row, span, snapshot.sources, Boolean(conflict.priorCommitment));
    return parsed ? [{ index, parsed }] : [];
  }).filter(({ parsed }, index, all) =>
    all.findIndex((candidate) => sameCommitment(candidate.parsed.values, parsed.values)) === index);
}

function canRevise(row: Requirement, snapshot: AnalysisSnapshot) {
  return row.status === "confirmed" && row.intent === "required" && !row.reviewReason && !row.needsReview &&
    !isSemanticallyRejected(row.semanticAudit) && Boolean(row.evidence[0] &&
      adjudicableCommitment(row, row.evidence[0], snapshot.sources, true));
}

export const revisableDecisions = (snapshot: AnalysisSnapshot) =>
  snapshot.requirements.filter((row) => canRevise(row, snapshot) ||
    row.contextual && row.status === "confirmed" && row.semanticAudit?.verdict === "supported" &&
      snapshot.resolved.some(({ requirementId }) => requirementId === row.id) &&
      !snapshot.conflicts.some(({ requirementIds }) => requirementIds.includes(row.id))).map(({ id }) => id);

export function conflictChoices(snapshot: AnalysisSnapshot) {
  return snapshot.conflicts.flatMap((conflict) => {
    const row = snapshot.requirements.find(({ id }) => id === conflict.requirementIds[0]);
    if (!row || snapshot.conflicts.some((other) => other !== conflict && other.requirementIds.includes(row.id))) return [];
    const candidates = alternatives(snapshot, conflict, row);
    if (candidates.length < 2) return [];
    return candidates.filter(({ parsed }) => respectsBudgetCeiling(parsed, snapshot.requirements)).map(({ index, parsed }) => ({
      conflictId: conflict.id, decisionId: row.id, alternative: index,
      action: conflict.priorCommitment && sameSpan(conflict.priorCommitment.evidence[0], parsed.evidence)
        ? "reject" as const : "accept" as const,
    }));
  });
}

export function resolveConflict(snapshot: AnalysisSnapshot, input: ReturnType<typeof conflictChoices>[number]) {
  if ((snapshot.resolutions?.length ?? 0) >= 32 || !conflictChoices(snapshot).some((choice) =>
    choice.conflictId === input.conflictId && choice.decisionId === input.decisionId &&
    choice.alternative === input.alternative && choice.action === input.action)) return;
  const conflict = snapshot.conflicts.find(({ id }) => id === input.conflictId)!;
  const row = snapshot.requirements.find(({ id }) => id === input.decisionId)!;
  const selected = adjudicableCommitment(row, conflict.evidence[input.alternative], snapshot.sources, true)!;
  const before = conflict.priorCommitment;
  const basis = input.action === "reject" && before ? before : row;
  const resolved: Requirement = {
    ...basis, status: "confirmed", intent: "required", question: "", needsReview: false, reviewReason: null,
    scopeQualifier: undefined, description: row.category === "budget" ? "Project budget" : decisionTopic(row)?.title ?? "Milestone date",
    currentEvidenceCount: 1, commitmentDisplay: selected.display,
    evidence: combineEvidence([selected.evidence, ...basis.evidence, ...conflict.evidence]),
    semanticAudit: undefined,
  };
  const questions = deriveAnalysis(snapshot).questions.filter((question) => question.requirementId === row.id)
    .map((question) => ({ ...question, status: "resolved" as const }));
  return {
    ...snapshot, requirements: snapshot.requirements.map((item) => item.id === row.id ? resolved : item),
    conflicts: snapshot.conflicts.filter(({ id }) => id !== conflict.id),
    resolved: [...snapshot.resolved.filter(({ requirementId }) => requirementId !== row.id), ...questions],
    resolutions: [...snapshot.resolutions ?? [], {
      conflictId: conflict.id, decisionId: row.id, action: input.action, selected: selected.evidence, ...(before && { previous: before.evidence[0] }),
      alternatives: conflict.evidence,
      reason: input.action === "reject" ? "Reviewer retained the prior commitment." : "Reviewer selected this source-backed commitment.",
    }],
  } satisfies AnalysisSnapshot;
}

export function explicitCommitmentSelection(snapshot: AnalysisSnapshot, target: Requirement, source: Source, question: ClientQuestion) {
  const text = source.text.trim();
  if (!["budget", "timeline"].includes(target.category) || /[?;\n]|\b(?:not|instead|rather|or|around|about|roughly|approximately|maybe|if|after|before)\b/i.test(text)) return;
  const choices = conflictChoices(snapshot).filter(({ decisionId }) => decisionId === target.id);
  if (!choices.length) return;
  const conflict = snapshot.conflicts.find(({ id }) => id === choices[0].conflictId)!;
  const candidates = alternatives(snapshot, conflict, target);
  const units = new Set(candidates.flatMap(({ parsed }) => parsed.values.map((value) => "unit" in value ? value.unit : undefined)));
  const span = exactSpan(source, text, source.text.indexOf(text));
  if (!span) return;
  const answer = adjudicableCommitment(target, span, [source], false, { unit: units.size === 1 ? [...units][0] : undefined });
  const value = text.replace(/^(?:please )?(?:use|select|choose|approve)\s+/i, "").replace(/[.!]$/, "");
  const dateOnly = value.replace(/^(?:deliver(?:y)?\s+)?(?:by|on)\s+/i, "");
  const shortDate = target.category === "timeline" && dateMentions(dateOnly).find((date) => date.quote === dateOnly && date.year === null);
  const ordinal = /^(?:the\s+)?(first|second)(?:\s+(?:option|alternative|one))?$/i.exec(value)?.[1].toLowerCase();
  const visibleOrdinal = ordinal && question.text.startsWith("Which commitment applies:") && candidates.length === 2 &&
    candidates.every(({ index }, position) => index === position) ? (ordinal === "first" ? 0 : 1) : undefined;
  const matching = candidates.filter(({ index, parsed }) => {
    if (visibleOrdinal !== undefined) return index === visibleOrdinal;
    if (answer) return sameCommitment(answer.values, parsed.values);
    return shortDate && parsed.values.length === 1 && !("unit" in parsed.values[0]) && !datesDisagree(shortDate, parsed.values[0]);
  });
  if (matching.length !== 1) return;
  const choice = choices.find(({ alternative }) => alternative === matching[0].index);
  const next = choice && resolveConflict(snapshot, choice);
  if (!next) return;
  return { ...next, requirements: next.requirements.map((row) => row.id === target.id
    ? { ...row, evidence: combineEvidence([row.evidence[0], span, ...row.evidence]), currentEvidenceCount: 2,
      commitmentDisplay: row.commitmentDisplay ?? row.evidence[0].quote.slice(0, 100) } : row),
    sources: [...next.sources, source], clarifications: [...next.clarifications, {
    ...source, kind: "clarification" as const, questionId: question.id, question: question.text, outcome: "resolved" as const,
  }] };
}
