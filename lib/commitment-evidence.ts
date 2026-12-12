import type { AnalysisResult, Evidence, Requirement } from "./models";

export function sameSpan(a: Evidence, b: Evidence) {
  return a.sourceId === b.sourceId && a.start === b.start && a.end === b.end && a.quote === b.quote;
}

type Context = Pick<AnalysisResult, "conflicts" | "resolutions">;

export function commitmentEvidence(row: Requirement, context: Context) {
  if (row.category !== "budget" && row.category !== "timeline") return undefined;
  const conflict = context.conflicts.find(({ requirementIds }) => requirementIds.includes(row.id));
  const events = (context.resolutions ?? []).filter(({ decisionId }) => decisionId === row.id);
  const active = conflict?.priorCommitment ?? (row.status === "confirmed" ? row : undefined);
  const hasHistory = row.currentEvidenceCount !== undefined || events.length > 0;
  if (!conflict && !hasHistory) return undefined;
  const spans = [...row.evidence];
  for (const span of conflict?.evidence ?? []) if (!spans.some((item) => sameSpan(item, span))) spans.push(span);
  return spans.map((span) => {
    if (active?.evidence.slice(0, active.currentEvidenceCount ?? active.evidence.length).some((item) => sameSpan(item, span))) {
      return { span, role: "Active commitment" };
    }
    if (conflict?.evidence.some((item) => sameSpan(item, span))) {
      return { span, role: conflict.priorCommitment ? "Pending proposal" : "Unresolved alternative" };
    }
    const event = events.findLast(({ selected, alternatives }) => sameSpan(selected, span) || alternatives.some((item) => sameSpan(item, span)));
    const approved = events.some(({ selected, previous }) => sameSpan(selected, span) || Boolean(previous && sameSpan(previous, span)));
    const role = approved ? "Previously approved commitment" : event?.action === "reject" ? "Rejected proposal"
      : event?.alternatives.every(({ sourceId }) => sourceId === "request") ? "Unselected original alternative"
        : "Historical evidence";
    return { span, role };
  });
}

export function distinctExplanations(explanations: string[]) {
  const seen = new Set<string>();
  return explanations.filter((text) => {
    const key = text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?]+$/, "");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
