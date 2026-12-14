import { atomicClauseActions, clauses, evidenceConcern } from "./coverage";
import { normalise } from "./decisions";
import { verifyEvidence } from "./evidence";
import type { Evidence, Requirement, Source } from "./models";
import { permissionActionClaim } from "./permission-coverage";

const categories = new Set<Requirement["category"]>(["scope", "features", "deliverables"]);
const independentAuditIssues = new Set<NonNullable<Requirement["semanticAudit"]>["issue"]>([
  "assumption", "quantity", "threshold", "condition", "qualifier", "negation",
  "optional_scope", "future_scope", "hypothetical", "ownership", "conflict", "superseded", "invalid_evidence",
]);
const revision = /\b(?:originally|formerly|previously|supersed\w*|overrid\w*|no longer|used to|changed from|revised from|instead|replac(?:es|ed)|going forward)\b/i;

const followingQualifier = /^\s*(?:[;,.]\s*|but\s+|however\s+)*(?:except|unless|provided that|subject to|only if|on condition)\b/i;

const encloses = (outer: Evidence, inner: Evidence) =>
  outer.sourceId === inner.sourceId && outer.start <= inner.start && outer.end >= inner.end;

function sourceContexts(sources: Source[]) {
  return new Map(sources.map((source) => [source.id, { source, clauses: clauses(source.text) }]));
}

function permissionProof(row: Requirement, contexts: ReturnType<typeof sourceContexts>) {
  if (!categories.has(row.category) || row.intent !== "required" || row.scopeQualifier || row.commitmentDisplay ||
      row.status === "missing" || row.currentEvidenceCount || row.question.trim() ||
      (row.reviewReason && row.reviewReason !== "The meaning of the source needs human review.") ||
      (row.explanation.trim() && row.semanticAudit?.verdict !== "supported") ||
      (row.semanticAudit && independentAuditIssues.has(row.semanticAudit.issue)) || !row.evidence.length) return;
  const claim = permissionActionClaim(row.description);
  if (!claim) return;
  const supported = new Set<string>();
  let wholeClauses = true;
  for (const span of row.evidence) {
    const context = contexts.get(span.sourceId);
    if (!context || revision.test(context.source.text)) return;
    const exact = verifyEvidence(span, [context.source]);
    if (!exact || exact.start !== span.start || exact.end !== span.end || evidenceConcern(span, context.source, "required")) return;
    const containing = context.clauses.find(({ start, end }) =>
      start <= span.start && end >= span.end - Number(/[.!]$/.test(span.quote)));
    if (!containing || followingQualifier.test(context.source.text.slice(containing.end))) return;
    const sourceGrant = permissionActionClaim(containing.text, true);
    if (!sourceGrant || sourceGrant.actor !== claim.actor || sourceGrant.object !== claim.object) return;
    wholeClauses &&= Boolean(permissionActionClaim(containing.text));
    for (const action of sourceGrant.actions) supported.add(action);
  }
  if (claim.actions.every((action) => supported.has(action))) return { ...claim, wholeClauses };
}

export function equivalentAtomicPermissions(left: Requirement, right: Requirement, sources: Source[]) {
  if (left.status !== "confirmed" || right.status !== "confirmed") return false;
  const contexts = sourceContexts(sources);
  const first = permissionProof({ ...left, explanation: "" }, contexts);
  const second = permissionProof({ ...right, explanation: "" }, contexts);
  return first?.actions.length === 1 && second?.actions.length === 1 &&
    first.actor === second.actor && first.object === second.object && first.actions[0] === second.actions[0];
}

export function redundantActionAliases(
  rows: Requirement[], verified: Requirement[], sources: Source[], protectedIds: ReadonlySet<string>,
) {
  const retired = new Map<string, string>();
  const contexts = sourceContexts(sources);
  const proof = new Map(rows.flatMap((row) => {
    const claim = !protectedIds.has(row.id) && permissionProof(row, contexts);
    return claim ? [[row.id, claim] as const] : [];
  }));
  const atomic = verified.filter((row) => proof.get(row.id)?.actions.length === 1);
  const order = new Map(rows.map(({ id }, index) => [id, index]));
  const supportedIds = new Set(verified.map(({ id }) => id));
  for (const row of rows) {
    const claim = proof.get(row.id);
    if (!claim) continue;
    const canonical = claim.actions.map((action) => atomic.find((candidate) => {
      if (candidate.id === row.id || retired.has(candidate.id)) return false;
      const other = proof.get(candidate.id)!;
      if (claim.actor !== other.actor || claim.object !== other.object || action !== other.actions[0]) return false;
      // Keep the earliest already verified atomic decision. A weaker copy
      // cannot retire it or replace evidence.
      return claim.actions.length > 1 || !supportedIds.has(row.id) || order.get(candidate.id)! < order.get(row.id)!;
    }));
    if (canonical.some((candidate) => !candidate)) continue;
    const surviving = canonical.flatMap((candidate) => candidate?.evidence ?? []);
    const identicalSpans = row.evidence.every((span) => surviving.some((kept) => encloses(kept, span)));
    const distinctAtomicSpans = claim.actions.length === 1 && claim.wholeClauses && proof.get(canonical[0]!.id)?.wholeClauses &&
      surviving.length > 0 &&
      row.evidence.every((span) => surviving.every(({ sourceId }) => sourceId === span.sourceId));
    if (identicalSpans || distinctAtomicSpans) retired.set(row.id, canonical[0]!.id);
  }
  for (const row of rows) {
    if (retired.has(row.id) || protectedIds.has(row.id) || !categories.has(row.category) ||
        row.intent !== "required" || row.scopeQualifier || row.commitmentDisplay ||
        row.status === "missing" || row.currentEvidenceCount || row.question.trim() ||
        (row.semanticAudit && independentAuditIssues.has(row.semanticAudit.issue)) || !row.evidence.length) continue;
    const trimmed = row.description.trim().replace(/[.!]$/, "");
    const leadPerm = permissionActionClaim(row.description, true);
    const trailingText = leadPerm ? trimmed.slice(leadPerm.matchedLength) : trimmed;
    const segments = trailingText.split(/\s*(?:,\s*(?:and\s+)?|\s+and\s+)\s*/i).map((part) => part.trim()).filter(Boolean);
    if (!leadPerm && segments.length < 2) continue;
    const atomicTrailing = segments.every((segment) => {
      const found = atomicClauseActions(segment);
      return found.length === 1 && normalise(found[0]) === normalise(segment);
    });
    if (!atomicTrailing) continue;
    const permTargets = leadPerm ? leadPerm.actions.map((action) => verified.find((candidate) => {
      const other = candidate.id !== row.id && !retired.has(candidate.id) && proof.get(candidate.id);
      return other && other.actions.length === 1 && other.actor === leadPerm.actor &&
        other.object === leadPerm.object && other.actions[0] === action;
    })) : [];
    const trailingTargets = segments.map((segment) => verified.find((candidate) =>
      candidate.id !== row.id && !retired.has(candidate.id) &&
      categories.has(candidate.category) && candidate.intent === "required" &&
      normalise(candidate.description) === normalise(segment) &&
      row.evidence.every((span) => candidate.evidence.some((kept) => encloses(kept, span)))));
    const allTargets = [...permTargets, ...trailingTargets];
    if (allTargets.length >= 2 && allTargets.every((candidate) => candidate !== undefined) &&
        row.evidence.every((span) => allTargets.some((candidate) => candidate!.evidence.some((kept) => encloses(kept, span))))) {
      retired.set(row.id, allTargets[0]!.id);
    }
  }
  return retired;
}
