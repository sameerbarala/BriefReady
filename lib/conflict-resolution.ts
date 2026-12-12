import { deriveAnalysis, type AnalysisSnapshot } from "./analysis";
import { sameCommitment } from "./commitment-answer";
import { adjudicableCommitment, respectsBudgetCeiling, sourceConflict } from "./commitments";
import { combineEvidence, decisionTopic } from "./decisions";
import { isSemanticallyRejected, type Conflict, type Evidence, type Requirement } from "./models";

export function sameSpan(a: Evidence, b: Evidence) {
  return a.sourceId === b.sourceId && a.start === b.start && a.end === b.end && a.quote === b.quote;
}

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
  snapshot.requirements.filter((row) => canRevise(row, snapshot)).map(({ id }) => id);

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
      conflictId: conflict.id, decisionId: row.id, action: input.action, selected: selected.evidence,
      alternatives: conflict.evidence,
      reason: input.action === "reject" ? "Reviewer retained the prior commitment." : "Reviewer selected this source-backed commitment.",
    }],
  } satisfies AnalysisSnapshot;
}
