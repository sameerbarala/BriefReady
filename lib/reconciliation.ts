import { redundantActionAliases } from "./action-reconciliation";
import { canonicalPermissionAudit, permissionActionClaim, permissionAuditConflict } from "./permission-coverage";
import { planningDecisionTopics, planningDetails } from "./planning-coverage";
import type { AnalysisSnapshot } from "./analysis";
import { combineEvidence } from "./decisions";
import type { Evidence, ProposedDecision, Requirement, Source } from "./models";

const form = /\b(?:forms?|submissions?|enquir(?:y|ies)|inquir(?:y|ies))\b/i;
const routing = /\b(?:recipients?|destination|routing|inbox|(?:submission|enquiry) e-?mail)\b|\b(?:where|who)\b.{0,100}\b(?:sent|send|go|receiv\w*|deliver\w*)\b|\b(?:sent|send|rout\w*|forward\w*|deliver\w*)\s+(?:all\s+)?(?:.{0,55}\s+)?to\b/i;
const fields = /\bfields?\b|\b(?:form|enquir(?:y|ies)|inquir(?:y|ies))\b.{0,40}\bcollect\b|\bwhat\b.{0,50}\bcollect\b/i;
const otherRouting = /\b(?:reliability|retry|retries|failure|deliverability|fallback|backup|receipt|acknowledg\w*|confirmation email|spam)\b/i;
const gallery = /\b(?:galler(?:y|ies)|destination (?:photos?|photographs?|images?))\b/i;
const photoSupply = /\b(?:suppl\w*|provid\w*|ownership|responsib\w*)\b/i;
const maintenance = /\b(?:after launch|post[- ]launch|maintain\w*|maintenance|updates?|updating)\b/i;
const otherAssets = /\b(?:captions?|copy|metadata|translations?|videos?|alt text)\b/i;

const facets = {
  "product-fields": { label: planningDetails["product-fields"].description, question: planningDetails["product-fields"].question },
  "stock-threshold": { label: planningDetails["stock-threshold"].description, question: planningDetails["stock-threshold"].question },
  "alert-recipients": { label: planningDetails["alert-recipients"].description, question: planningDetails["alert-recipients"].question },
  "alert-channel": { label: planningDetails["alert-channel"].description, question: planningDetails["alert-channel"].question },
  "form-fields": { label: "Form fields", question: "What information should the form collect?" },
  "form-routing": { label: "Form submission destination", question: "Where should form submissions be sent?" },
  "gallery-supply": { label: "Gallery photo supply", question: "Who will supply the gallery photographs?" },
  "gallery-maintenance": { label: "Gallery maintenance", question: "Who will maintain and update the gallery after launch?" },
  "payment-provider": { label: "Payment provider", question: "Which payment provider should the store use?" },
  "payment-methods": { label: "Payment methods", question: "Which payment methods should the store accept?" },
  "shipping-zones": { label: "Shipping zones", question: "Which shipping zones should the store serve?" },
  "shipping-charges": { label: "Shipping charges", question: "What shipping charges should apply?" },
} as const;
export type DecisionFacet = keyof typeof facets;

function textFacets(text: string): DecisionFacet[] {
  const result: DecisionFacet[] = [];
  if (form.test(text) && !otherRouting.test(text)) {
    if (fields.test(text) && !/\b(?:destination|recipient) field\b/i.test(text)) result.push("form-fields");
    if (routing.test(text) &&
        !/\b(?:preferred|travel|trip|holiday) destination\b/i.test(text.replace(/\b(?:submission|form|enquiry) destination\b/gi, ""))) {
      result.push("form-routing");
    }
  }
  if (gallery.test(text) && !otherAssets.test(text)) {
    const maintains = maintenance.test(text);
    if (maintains) result.push("gallery-maintenance");
    if (photoSupply.test(text) && (!maintains || /\b(?:suppl\w*|provid\w*)\b/i.test(text))) {
      result.push("gallery-supply");
    }
  }
  if (/\b(?:payment (?:gateway|provider|processor)|process(?:es|ing)? payments? (?:with|through))\b/i.test(text)) result.push("payment-provider");
  if (/\bpayment methods?\b/i.test(text)) result.push("payment-methods");
  if (/\b(?:shipping (?:zones?|regions?|areas?)|delivery regions?)\b/i.test(text)) result.push("shipping-zones");
  if (/\b(?:shipping|delivery) (?:charges?|fees?|rates?)\b/i.test(text)) result.push("shipping-charges");
  return result;
}

const activeEvidence = (row: Requirement) => row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length);
const necessary = (row: Requirement) => row.intent === "required" || row.intent === "undecided";

export function decisionFacets(row: Requirement): DecisionFacet[] {
  if (!necessary(row)) return [];
  const subject = row.status === "confirmed" ? row.description : `${row.description} ${row.question}`;
  const keys = textFacets(subject);
  const planning = planningDecisionTopics(row);
  if (row.status !== "confirmed") return [...keys, ...planning];
  const evidence = activeEvidence(row).map(({ quote }) => quote).join(" ");
  const observed = textFacets(evidence);
  return [...keys.filter((facet) => observed.includes(facet) ||
    (facet === "payment-provider" && /\b(?:stripe|razorpay|paypal|adyen|square)\b/i.test(evidence))), ...planning];
}

function surface(row: Requirement, facet: DecisionFacet) {
  const subject = [row.description, row.question, ...activeEvidence(row).map(({ quote }) => quote)].join(" ");
  if (facet.startsWith("form-")) return subject.match(/\b(booking|contact|support|quote|lead capture|registration|feedback)\s+(?:(?:enquir(?:y|ies)|inquir(?:y|ies))\s+)?(?:forms?|enquir(?:y|ies)|inquir(?:y|ies)|submissions?)\b/i)?.[1]?.toLowerCase();
  if (facet.startsWith("gallery-")) return subject.match(/\b(destination|product|portfolio)\s+(?:galler(?:y|ies)|photos?|photographs?|images?)\b/i)?.[1]?.toLowerCase();
  return undefined;
}

function sameSurface(left: Requirement, right: Requirement, facet: DecisionFacet, context: readonly Requirement[]) {
  const a = surface(left, facet);
  const b = surface(right, facet);
  if (a && b) return a === b;
  return new Set(context.filter(necessary).map((row) => surface(row, facet)).filter(Boolean)).size < 2;
}

export function clarificationAlias(row: Requirement, prior: readonly Requirement[], target?: Requirement) {
  const keys = decisionFacets(row);
  if (keys.length !== 1 || row.status !== "confirmed") return undefined;
  const [facet] = keys;
  const matches = prior.filter((candidate) => {
    const topics = decisionFacets(candidate);
    return topics.length === 1 && topics[0] === facet && sameSurface(candidate, row, facet, prior);
  });
  if (target && matches.includes(target)) return target;
  return matches.length === 1 ? matches[0] : undefined;
}

// An exact, stand-alone provider selection can answer the signed gateway
// question even when extraction returns no patch. It still goes through audit.
export function explicitProviderAnswer(target: Requirement | undefined, source: Source): ProposedDecision[] {
  if (!target || decisionFacets(target).join() !== "payment-provider") return [];
  const quote = source.text.trim();
  const selected = /^use (Stripe|Razorpay|PayPal|Adyen|Square) (?:as the payment (?:gateway|processor|provider)|to process (?:online |card |online card )?payments)[.!]?$/i.exec(quote);
  if (!selected) return [];
  return [{ key: target.key, category: target.category, description: `Use ${selected[1]} as the payment provider`,
    intent: "required", status: "confirmed", explanation: "", needsReview: false, question: "",
    evidence: [{ sourceId: source.id, quote, occurrence: null }] }];
}

const unverified = (row: Requirement) => row.semanticAudit?.verdict !== "supported" || row.semanticAudit.needsReview;
const questionId = (row: Requirement) => `question-${row.key}`;

export function reconcileVerifiedDecisions(snapshot: AnalysisSnapshot): AnalysisSnapshot {
  const { resolved } = snapshot;
  const requirements = snapshot.requirements.map((row) => row.semanticAudit
    ? { ...row, semanticAudit: canonicalPermissionAudit(row, row.semanticAudit) } : row);
  const conflicts = [...snapshot.conflicts];
  for (const row of requirements) {
    if (conflicts.some(({ requirementIds }) => requirementIds.includes(row.id))) continue;
    const review = permissionAuditConflict(row);
    if (review) conflicts.push(review);
  }
  const disputed = new Set(conflicts.flatMap(({ requirementIds }) => requirementIds));
  const verified = requirements.filter((row) =>
    row.status === "confirmed" && !unverified(row) && !row.needsReview && !row.reviewReason && !disputed.has(row.id));
  const keyed = new Map(verified.map((row) => [row.id, decisionFacets(row)]));
  const answered = new Map(resolved.map((question) => [question.id, question]));
  const aliases = new Map(snapshot.aliases?.map(({ formerId, decisionId }) => [formerId, decisionId]));
  const historical = new Map<string, Evidence[]>();
  const protectedIds = new Set([...disputed, ...resolved.map(({ requirementId }) => requirementId),
    ...(snapshot.resolutions ?? []).map(({ decisionId }) => decisionId)]);
  const actionAliases = redundantActionAliases(requirements, verified, snapshot.sources, protectedIds);
  for (const [retired, canonical] of actionAliases) {
    for (const [former, current] of aliases) if (current === retired) aliases.set(former, canonical);
    aliases.set(retired, canonical);
  }
  // Distinct exact supporting spans remain active evidence for the same atom.
  const actionEvidence = new Map<string, Evidence[]>();
  for (const row of requirements) {
    const canonicalId = actionAliases.get(row.id);
    if (!canonicalId || permissionActionClaim(row.description)?.actions.length !== 1) continue;
    const canonical = requirements.find(({ id }) => id === canonicalId)!;
    const additional = row.evidence.filter((span) => !canonical.evidence.some((evidence) => evidence.sourceId === span.sourceId &&
      evidence.start <= span.start && evidence.end >= span.end));
    if (additional.length) actionEvidence.set(canonical.id, [...(actionEvidence.get(canonical.id) ?? []), ...additional]);
  }
  const remaining = requirements.flatMap((row): Requirement[] => {
    if (actionAliases.has(row.id)) return [];
    if (row.status === "confirmed" || disputed.has(row.id) || row.reviewReason || row.semanticAudit?.verdict === "unsupported" ||
        row.semanticAudit?.verdict === "partial") return [row];
    const topics = decisionFacets(row);
    if (!topics.length) return [row];
    const matches = topics.map((facet) => verified.filter((candidate) => keyed.get(candidate.id)!.includes(facet) &&
      sameSurface(candidate, row, facet, requirements)));
    if (matches.every((group) => group.length === 1)) {
      const latestAnswer = snapshot.clarifications.at(-1)?.id;
      const candidates = matches.map(([candidate]) => candidate);
      const canonical = candidates.find((candidate) => activeEvidence(candidate).some(({ sourceId }) => sourceId === latestAnswer))
        ?? candidates.find((candidate) => activeEvidence(candidate).some(({ sourceId }) => sourceId !== "request"));
      const authority = canonical ?? candidates[0];
      for (const [former, current] of aliases) if (current === row.id) aliases.set(former, authority.id);
      aliases.set(row.id, authority.id);
      if (topics.length === 1 && row.evidence.length) {
        historical.set(authority.id, [...(historical.get(authority.id) ?? []), ...row.evidence]);
      }
      if (canonical && row.question) answered.set(questionId(row), {
        id: questionId(row), text: row.question, requirementId: canonical.id, status: "resolved",
        priority: row.category === "scope" || row.category === "integrations" ? "high" : "medium",
      });
      return [];
    }
    // Rewrite the active question only when the remaining facet is identifiable.
    // Preserve grounded unclear claims unchanged so the audit still refers to the same wording.
    if (row.status !== "missing" || topics.length !== 2 || matches.filter((group) => group.length === 1).length !== 1) return [row];
    const unanswered = topics[matches[0].length === 1 ? 1 : 0];
    const content = facets[unanswered];
    const scope = surface(row, unanswered);
    const multiple = new Set(requirements.map((candidate) => surface(candidate, unanswered)).filter(Boolean)).size > 1;
    const question = multiple && scope
      ? content.question.replace(/\b(?:the )?(form|gallery)\b/gi, (_, noun: string) => `the ${scope} ${noun}`)
      : content.question;
    return [{ ...row, description: content.label, question, semanticAudit: undefined }];
  });
  const clarifications = snapshot.clarifications.map((answer) => {
    const resolvedAlias = answered.get(answer.questionId);
    const target = verified.find(({ id }) => id === resolvedAlias?.requirementId);
    return answer.outcome === "open" && target && activeEvidence(target).some(({ sourceId }) => sourceId === answer.id)
      ? { ...answer, outcome: "resolved" as const } : answer;
  });
  const reconciled = remaining.map((original) => {
    const additional = actionEvidence.get(original.id);
    const row = additional ? { ...original, evidence: combineEvidence([...original.evidence, ...additional]) } : original;
    const older = historical.get(row.id);
    const activeCount = row.currentEvidenceCount ?? row.evidence.length;
    return older && activeCount <= 4
      ? { ...row, currentEvidenceCount: activeCount, evidence: combineEvidence([...row.evidence, ...older]) }
      : row;
  });
  return { ...snapshot, conflicts, ...(aliases.size > 0 && { aliases: [...aliases].slice(-400)
    .map(([formerId, decisionId]) => ({ formerId, decisionId })) }), requirements: reconciled, resolved: [...answered.values()], clarifications };
}
