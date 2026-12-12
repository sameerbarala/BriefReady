import { budgetEvidence, budgetMeaning } from "./budget-meaning";
import { clarificationAlias, explicitProviderAnswer } from "./reconciliation";
import { inspectDependencies } from "./dependency-graph";
import { buildDependencyGraph } from "./dependency-profiles";
import { dependencySummary } from "./dependency-summary";
import { budgetCeilingConflicts, reconcileCommitments, resolveSourceConflicts } from "./commitments";
import { completeCoverage, evidenceConcern, explicitExclusion, isBudgetMaximum, isInstructionEvidence, qualityExpectation, reconcileAuditedFeatureGaps, separateDesignModifier } from "./coverage";
import { combineEvidence, dateMentions, datesDisagree, decisionTopic, normalise, plainDescription, timelineTopic } from "./decisions";
import { verifyEvidence } from "./evidence";
import {
  categoryLabel, isSemanticallyRejected, type AnalysisResult, type Category, type Clarification, type ClientQuestion, type Conflict,
  type Extraction, type ProposedDecision, type Requirement, type Risk, type Source,
} from "./models";

const priority = { high: 0, medium: 1, low: 2 } as const;
const impact: Record<Category, Risk["severity"]> = {
  scope: "high", objective: "medium", deliverables: "high", features: "medium",
  design: "medium", constraints: "medium", timeline: "high", budget: "high", responsibilities: "medium",
  acceptance: "high", revisions: "medium", integrations: "high", hosting: "medium",
};
const riskImpact: Record<Category, string> = {
  scope: "Unclear boundaries make estimating effort and handling change requests harder.",
  objective: "The work may solve a different problem than the client expects.",
  deliverables: "The client and team may expect different hand-off items.",
  features: "An underspecified capability can lead to extra development and revisions.",
  design: "An undefined visual direction can lead to avoidable design revisions.",
  constraints: "Late constraints can force design or implementation changes.",
  timeline: "An undefined milestone makes scheduling and dependencies harder to coordinate.",
  budget: "Budget assumptions can put the proposed scope outside the client's expectations.",
  responsibilities: "Missing ownership can delay inputs, approvals or hand-off.",
  acceptance: "Without acceptance criteria, the client and team may disagree on when work is done.",
  revisions: "Unbounded revisions can add work after a first delivery.",
  integrations: "Unknown access, platform limits or dependencies can change feasibility and effort.",
  hosting: "The launch or hand-off may stall if ongoing ownership is unclear.",
};

const vague = /\b(?:asap|as soon as possible|affordable|user[- ]friendly|easy to use|intuitive|tbd|to be decided|decided later)\b/i;
const vagueDesign = /\b(?:modern|premium|sleek|professional-looking)\b/i;
const appearance = /\b(?:visual|appearance|aesthetic|look and feel|styling|style|look|colors?|colours?|typography|palette)\b/i;
const commercialPremium = /\bpremium (?:tier|subscription|plan|membership|account|access|features?)\b/i;
const differentSubject = /\b(?:tier|plan|subscription|payment|access|account|pricing|membership|feature|integration|performance|usability)\b/i;
const numericValues = (text: string) => [...text.matchAll(/\d+(?:[,.]\d+)*/g)].map(([value]) => value.replaceAll(",", ""));
const deliverableCategories: Category[] = ["scope", "deliverables", "features", "integrations"];
const slugToId = (key: string) => `decision-${key}`;
const questionId = (key: string) => `question-${key}`;
export const supportedText = ({ category, evidence, currentEvidenceCount, commitmentDisplay }: Requirement) => {
  if (commitmentDisplay) return commitmentDisplay;
  if (currentEvidenceCount) return evidence.slice(0, currentEvidenceCount).map(({ quote }) => quote).join(" / ");
  const current = category === "timeline" && evidence[0]?.sourceId !== "request"
    ? evidence.filter(({ sourceId }) => sourceId === evidence[0]?.sourceId) : evidence;
  return current.map(({ quote }) => quote).join(" / ");
};

function groundDecision(candidate: ProposedDecision, sources: Source[], existingCategory?: Category): Requirement | null {
  const verified = candidate.status === "missing" ? [] : candidate.evidence
    .map((span) => verifyEvidence(span, sources)).filter((span) => span !== null);
  const sourceFor = (id: string) => sources.find((source) => source.id === id)!;
  if (candidate.status !== "missing" && (!verified.length ||
      verified.some((span) => isInstructionEvidence(span, sourceFor(span.sourceId))))) return null;
  const statedQuality = candidate.intent !== "excluded" && ["design", "constraints", "objective", "acceptance", "features"].includes(candidate.category) &&
    verified.length > 0 && verified.every((span) => qualityExpectation(span, sourceFor(span.sourceId)));
  const intent = candidate.intent === "required" && verified.length &&
    verified.every(({ quote }) => explicitExclusion.test(quote)) ? "excluded" : statedQuality && candidate.intent === "optional" ? "required" : candidate.intent;
  const visual = candidate.intent !== "excluded" &&
    ["features", "constraints", "objective"].includes(candidate.category) &&
    (appearance.test(candidate.description) || (statedQuality && verified.some(({ quote }) => vagueDesign.test(quote)))) &&
    !differentSubject.test(candidate.description) && (candidate.status !== "confirmed" ||
      verified.some(({ quote }) => appearance.test(quote) || vagueDesign.test(quote)));
  const usability = candidate.intent !== "excluded" && ["design", "constraints", "objective", "features"].includes(candidate.category) &&
    /\b(?:easy to use|ease[- ]of[- ]use|user[- ]friendly|easy to navigate|usability|intuitive)\b/i.test(
      candidate.description + " " + verified.map(({ quote }) => quote).join(" ")) &&
    !appearance.test(candidate.description);
  const category = existingCategory ?? (usability ? "acceptance" : visual ? "design" : candidate.category);
  let evidence = verified;
  let budgetDescription: string | undefined;
  let proposedBudget = false;
  let scopeQualifier: Requirement["scopeQualifier"];
  if (category === "budget" && candidate.status === "confirmed" && verified.length === 1) {
    const span = verified[0];
    const source = sourceFor(span.sourceId);
    const contextual = budgetEvidence(span, source);
    const inferred = budgetMeaning(contextual.quote);
    const asserted = budgetMeaning(candidate.description);
    proposedBudget = inferred === "Proposed budget";
    if (inferred && !evidenceConcern(contextual, source, intent)) {
      const mismatched = asserted && inferred !== asserted;
      const clippedQualifier = inferred !== "Stated budget" && inferred !== budgetMeaning(span.quote);
      if (mismatched || clippedQualifier) {
        budgetDescription = contextual.quote.slice(0, 240);
        evidence = [contextual];
      }
      if (isBudgetMaximum(contextual.quote)) scopeQualifier = "maximum_budget";
    }
  }
  let reviewReason: string | null = null;
  if (candidate.status !== "missing") {
    const concern = verified.map((span) => evidenceConcern(span, sourceFor(span.sourceId), intent)).find(Boolean);
    if (verified.length !== candidate.evidence.length) {
      reviewReason = "Some supporting quotations could not be located exactly.";
    } else if (proposedBudget) {
      reviewReason = "The source proposes a budget for review.";
    } else if (concern) {
      reviewReason = concern;
    } else if (candidate.status === "confirmed" && category === "budget" && intent === "required" &&
      !verified.some(({ quote }) => /\d|\b(?:free|unlimited|no budget cap)\b/i.test(quote))) {
      reviewReason = "The quotation does not establish a concrete budget.";
    } else if (candidate.status === "confirmed") {
      const values = verified.flatMap(({ quote }) => numericValues(quote));
      if (values.length && numericValues(candidate.description).some((number) => !values.includes(number))) {
        reviewReason = "A number in this decision is missing from its quotation.";
      }
    }
    if (!reviewReason && candidate.needsReview && !statedQuality) {
      reviewReason = "The meaning of the source needs human review.";
    } else if (!reviewReason && candidate.status === "confirmed") {
      if (intent === "required" && deliverableCategories.includes(candidate.category)) {
        evidence = verified.map((span) => separateDesignModifier(span, sourceFor(span.sourceId)));
      }
      if (["optional", "future", "undecided"].includes(intent) ||
          evidence.some(({ quote }) => vague.test(quote) ||
            (category === "timeline" && /\b(?:before|by|in) (?:the )?(?:spring|summer|fall|autumn|winter|holidays?)\b/i.test(quote)) ||
            /\bunexpectedly (?:high|low)\b/i.test(quote) ||
            (["features", "constraints", "design", "acceptance"].includes(category) && vagueDesign.test(quote) && !commercialPremium.test(quote)))) {
        reviewReason = "The quotation contains a qualifier or preference that needs clarification.";
      }
    }
  }
  return {
    ...candidate,
    category, intent, needsReview: candidate.needsReview && !statedQuality,
    description: budgetDescription ?? (evidence.some((span, index) => span !== verified[index]) ? evidence.map(({ quote }) => quote).join(" / ") : candidate.description),
    id: slugToId(candidate.key),
    status: reviewReason ? "unclear" : candidate.status,
    evidence,
    ...(scopeQualifier && { scopeQualifier }),
    reviewReason,
  };
}

function sameEvidence(left: Requirement, right: Requirement) {
  return left.intent === right.intent && Boolean(left.evidence.length && right.evidence.length) &&
    left.evidence.map(({ quote }) => normalise(quote)).sort().join("|") === right.evidence.map(({ quote }) => normalise(quote)).sort().join("|");
}

function groundConflicts(extraction: Extraction, sources: Source[], batch: string): Conflict[] {
  return extraction.conflicts.flatMap((conflict, index) => {
    const evidence = conflict.evidence.map((span) => verifyEvidence(span, sources));
    const spans = evidence.filter((span) => span !== null)
      .filter((span) => !isInstructionEvidence(span, sources.find(({ id }) => id === span.sourceId)!));
    const distinct = spans.some((a) => spans.some((b) =>
      (a.sourceId !== b.sourceId || a.end <= b.start || b.end <= a.start) && normalise(a.quote) !== normalise(b.quote)));
    if (spans.length !== evidence.length || !distinct) return [];
    return [{ id: `conflict-${batch}-${index}`, explanation: conflict.explanation,
      requirementIds: conflict.keys.map(slugToId), evidence: spans }];
  });
}

function opposedScope(left: Requirement, right: Requirement) {
  if (!deliverableCategories.includes(left.category) && !deliverableCategories.includes(right.category)) return false;
  if (left.status !== "confirmed" || right.status !== "confirmed" || left.intent === right.intent ||
      ![left.intent, right.intent].includes("excluded") || ![left.intent, right.intent].includes("required")) return false;
  const subject = ({ quote }: Requirement["evidence"][number]) => normalise(quote)
    .replace(/^(?:please )?(?:(?:we|you) (?:must |should |will )?)?(?:do not |don t |must not |should not |no |without )?(?:(?:include|add|exclude|avoid|support|enable|integrate) )?/, "")
    .replace(/^(?:an?|the) /, "").replace(/ (?:is|are) (?:not included|not required|out of scope)$/, "");
  return left.evidence.some((a) => right.evidence.some((b) => subject(a).length > 3 && subject(a) === subject(b)));
}

function scopeConflicts(rows: Requirement[], batch: string, existing: Conflict[], answerId?: string) {
  const conflicts: Conflict[] = [];
  for (const [index, left] of rows.entries()) {
    for (const right of rows.slice(index + 1)) {
      if (answerId && ![...left.evidence, ...right.evidence].some(({ sourceId }) => sourceId === answerId)) continue;
      if (!opposedScope(left, right) || [...existing, ...conflicts].some(({ requirementIds }) =>
        requirementIds.includes(left.id) || requirementIds.includes(right.id))) continue;
      conflicts.push({ id: `conflict-${batch}-scope-${conflicts.length}`, requirementIds: [left.id, right.id],
        explanation: "The same scope item appears as both included and excluded. Confirm which instruction applies.",
        evidence: [...left.evidence, ...right.evidence] });
    }
  }
  return conflicts;
}

export interface AnalysisSnapshot {
  title: string;
  summary: string;
  sources: Source[];
  requirements: Requirement[];
  conflicts: Conflict[];
  clarifications: Clarification[];
  resolved: ClientQuestion[];
  projectId?: string;
  resolutions?: AnalysisResult["resolutions"];
  aliases?: AnalysisResult["aliases"];
}

function markDisputed(requirements: Requirement[], conflicts: Conflict[]) {
  return requirements.map((row): Requirement => {
    const conflict = conflicts.find(({ requirementIds, evidence }) => requirementIds.includes(row.id) ||
      row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length).some((span) => evidence.some((item) =>
        item.sourceId === span.sourceId && item.start === span.start && item.end === span.end)));
    if (!conflict) return row;
    return { ...row, status: "unclear", evidence: row.evidence.length ? row.evidence : conflict.evidence,
      reviewReason: "The source contains a potential contradiction. Confirm which commitment applies." };
  });
}

function distinctDecisions(rows: Requirement[], keepIds = new Set<string>(), targetId?: string) {
  const groups = new Map<string, Requirement[]>();
  for (const row of rows) {
    const topic = decisionTopic(row);
    // Confirmed wording that differs is kept separate unless the timeline
    // conflict check establishes that the dates belong to the same decision.
    const dates = row.status === "confirmed" ? dateMentions(supportedText(row)) : [];
    const key = topic
      ? `timeline:${topic.id}`
      : `text:${row.category}:${normalise(row.description)}`;
    const group = groups.get(key) ?? [];
    const differentCommitment = group.some((prior) => prior.status === "confirmed" && row.status === "confirmed" &&
      (prior.intent !== row.intent || (!sameEvidence(prior, row) && (!dates.length ||
        !dateMentions(supportedText(prior)).some((date) => dates.every((other) => !datesDisagree(date, other)))))));
    if (differentCommitment) groups.set(row.id, [row]);
    else groups.set(key, [...group, row]);
  }

  const strength = (row: Requirement) => Number(Boolean(row.reviewReason?.includes("contradiction"))) * 40 +
    (row.status === "confirmed" ? 20 : row.status === "unclear" ? 10 : 0) +
    (row.id === targetId ? 4 : Number(keepIds.has(row.id)) * 2);
  return [...groups.values()].map((group) => {
    const [winner, ...aliases] = group.toSorted((a, b) => strength(b) - strength(a));
    if (!decisionTopic(winner)) return winner;
    return { ...winner, evidence: combineEvidence([winner, ...aliases].flatMap(({ evidence }) => evidence)) };
  });
}

function timelineConflicts(rows: Requirement[], batch: string, existing: Conflict[]): Conflict[] {
  const confirmed = rows.filter((row) => row.status === "confirmed" && decisionTopic(row));
  const conflicts: Conflict[] = [];
  for (const [index, left] of confirmed.entries()) {
    for (const right of confirmed.slice(index + 1)) {
      if (decisionTopic(left)?.id !== decisionTopic(right)?.id ||
          [...existing, ...conflicts].some(({ requirementIds }) =>
            requirementIds.includes(left.id) && requirementIds.includes(right.id))) continue;
      const leftDates = dateMentions(supportedText(left));
      const rightDates = dateMentions(supportedText(right));
      if (!leftDates.some((date) => rightDates.some((other) => datesDisagree(date, other)))) continue;
      conflicts.push({ id: `conflict-${batch}-timeline-${conflicts.length}`,
        explanation: "The sources give different dates for the same milestone.",
        requirementIds: [left.id, right.id], evidence: combineEvidence([...left.evidence, ...right.evidence]) });
    }
  }
  return conflicts;
}

function budgetConflicts(rows: Requirement[], batch: string, existing: Conflict[], answerId?: string): Conflict[] {
  const candidates = rows.flatMap((row) => {
    if (row.category !== "budget" || row.status !== "confirmed" || row.intent !== "required") return [];
    return (row.currentEvidenceCount ? row.evidence.slice(0, row.currentEvidenceCount) : row.evidence).flatMap((span) => {
      if (isBudgetMaximum(span.quote)) return [];
      const amount = span.quote.match(/\b(?:total project budget|total budget|overall project budget)\b[^.!?;]{0,25}?([₹$€£])\s*(\d+(?:[,.]\d+)*)/i);
      return amount ? [{ row, span, amount: amount[1] + amount[2].replaceAll(",", "") }] : [];
    });
  });
  const conflicts: Conflict[] = [];
  for (const [index, left] of candidates.entries()) {
    for (const right of candidates.slice(index + 1)) {
      if (left.amount === right.amount || (answerId && ![left.span.sourceId, right.span.sourceId].includes(answerId)) ||
          [...existing, ...conflicts].some(({ requirementIds }) =>
            requirementIds.includes(left.row.id) && requirementIds.includes(right.row.id))) continue;
      conflicts.push({ id: `conflict-${batch}-budget-${conflicts.length}`,
        explanation: "The sources name different amounts for the total project budget.",
        requirementIds: [...new Set([left.row.id, right.row.id])], evidence: [left.span, right.span] });
    }
  }
  return [...conflicts, ...budgetCeilingConflicts(rows, [...existing, ...conflicts], batch, answerId)];
}

const usabilityDecision = (row: Requirement) => row.category === "acceptance" &&
  /\b(?:usability|easy to use|ease of use|user friendly|user tasks|navigation)\b/.test(normalise(row.description + " " + row.question));

function decisionRisk(row: Requirement) {
  const subject = normalise(row.description + " " + row.question);
  if (usabilityDecision(row)) {
    return "Without agreed user tasks, the team cannot check that people can use the result as intended.";
  }
  if (row.category === "timeline") {
    const topic = decisionTopic(row);
    if (topic?.title) return `The team needs the ${topic.title.toLowerCase()} to schedule work and coordinate the hand-off.`;
  }
  if (row.category === "features") {
    if (/\b(?:fields|collect)\b/.test(subject)) return "Without a field list, the form may collect too little or unnecessary information.";
    if (/\b(?:recipient|destination|routing|who should receive)\b/.test(subject)) return "Submissions may reach the wrong inbox or have no clear owner.";
  }
  return riskImpact[row.category];
}

function groundedSummary(requirements: Requirement[], proposed: Extraction["summary"], sources: Source[]) {
  const confirmed = requirements.filter(({ status, intent }) => status === "confirmed" && intent !== "optional" && intent !== "future");
  const valid = proposed.map((item) => verifyEvidence(item, sources)).filter((span) =>
    span && confirmed.some((row) => row.evidence.some((item) => item.sourceId === span.sourceId && item.start === span.start && item.end === span.end)));
  return valid.length ? valid.map((span) => span?.quote).join(" / ") :
    confirmed.filter(({ category }) => ["scope", "objective", "deliverables"].includes(category)).slice(0, 2).map(supportedText).join(" / ");
}

export function initialSnapshot(extraction: Extraction, source: Source): AnalysisSnapshot {
  const sources = [source];
  const modelConflicts = groundConflicts(extraction, sources, "request");
  const rows = new Map<string, Requirement>();
  const missingEvidence = new Map<string, Requirement["evidence"]>();
  for (const candidate of extraction.decisions) {
    const row = groundDecision(candidate, sources);
    if (!row) continue;
    if (row.status === "missing" && candidate.evidence.length) {
      missingEvidence.set(row.id, candidate.evidence.map((span) => verifyEvidence(span, sources)).filter((span) => span !== null));
    }
    const previous = rows.get(row.key);
    if (!previous) rows.set(row.key, row);
    else if (previous.evidence.length && row.evidence.length && !sameEvidence(previous, row)) {
      modelConflicts.push({
        id: `conflict-request-duplicate-${modelConflicts.length}`, requirementIds: [row.id],
        explanation: "Two different quotations were assigned to the same decision. Confirm the intended scope.",
        evidence: [...previous.evidence, ...row.evidence],
      });
    } else if (previous.status === "missing" && row.status !== "missing") rows.set(row.key, row);
  }
  const reconciled = reconcileCommitments([...rows.values()], source, modelConflicts);
  const conflicts = reconciled.conflicts;
  const covered = completeCoverage(reconciled.rows, source, new Set(conflicts.flatMap(({ requirementIds }) => requirementIds)), missingEvidence);
  conflicts.push(...scopeConflicts(covered, "request", conflicts), ...timelineConflicts(covered, "request", conflicts),
    ...budgetConflicts(covered, "request", conflicts));
  const requirements = distinctDecisions(markDisputed(covered, conflicts));
  const proposedTitle = extraction.title && verifyEvidence(extraction.title, sources);
  const title = proposedTitle && !evidenceConcern(proposedTitle, source, "undecided") &&
    !conflicts.some(({ evidence }) => evidence.some(({ sourceId, start, end }) =>
      sourceId === proposedTitle.sourceId && start < proposedTitle.end && end > proposedTitle.start)) && proposedTitle.quote;
  return {
    title: title && title.length <= 80 && !title.includes("\n") ? title : "Project brief",
    sources, requirements, summary: groundedSummary(requirements, extraction.summary, sources),
    conflicts, clarifications: [], resolved: [],
  };
}

export function applyClarification(
  prior: AnalysisSnapshot, extraction: Extraction, source: Source, question: ClientQuestion,
): AnalysisSnapshot {
  const sources = [...prior.sources, source];
  const rows = new Map(prior.requirements.map((row) => [row.key, row]));
  const knownIds = new Set(prior.requirements.map(({ id }) => id));
  const target = prior.requirements.find(({ id }) => id === question.requirementId);
  const { addressed, cleared, introduced, coveredBySourceConflict, handledTopic } =
    resolveSourceConflicts(rows, prior.conflicts, prior.sources, source, target);
  const priorConflicts = prior.conflicts.filter(({ id }) => !cleared.has(id));
  const approved = prior.requirements.filter((row) => row.status === "confirmed" && row.currentEvidenceCount &&
    (row.category === "budget" || row.category === "timeline"));
  const overlaps = (a: Requirement["evidence"][number], b: Requirement["evidence"][number]) =>
    a.sourceId === b.sourceId && a.start < b.end && b.start < a.end;
  const historical = approved.flatMap((row) => row.evidence.slice(row.currentEvidenceCount));
  const active = approved.flatMap((row) => row.evidence.slice(0, row.currentEvidenceCount));
  const newConflicts = [...introduced, ...groundConflicts(extraction, sources, source.id)
    .filter(({ evidence, requirementIds }) => evidence.some(({ sourceId }) => sourceId === source.id) &&
      !requirementIds.some((id) => addressed.has(id)) && !evidence.every(coveredBySourceConflict))
    .flatMap((conflict) => {
      const evidence = conflict.evidence.filter((span) => active.some((item) => overlaps(span, item)) ||
        !historical.some((item) => overlaps(span, item)));
      if (evidence.length < 2) return [];
      return [{ ...conflict, evidence }];
    })];
  const affected = new Set(newConflicts.flatMap(({ requirementIds }) => requirementIds));
  const candidates = extraction.decisions.length ? extraction.decisions : explicitProviderAnswer(target, source);
  for (const candidate of candidates) {
    let previous = rows.get(candidate.key);
    // Existing signed sessions retain their category and decision identity.
    let row = groundDecision(candidate, sources, previous?.category);
    if (!row || row.status === "missing" || handledTopic(row)) continue;
    const currentEvidence = row.evidence.filter(({ sourceId }) => sourceId === source.id);
    if (!currentEvidence.length || currentEvidence.every(coveredBySourceConflict)) continue;
    const groundedPatch = { ...row, evidence: currentEvidence };
    const alias = clarificationAlias(groundedPatch, prior.requirements, target);
    const targetsEquivalentOpenKey = previous && alias?.id === target?.id && previous.id !== alias?.id &&
      previous.status !== "confirmed" && clarificationAlias(groundedPatch, prior.requirements, previous)?.id === previous.id;
    if (alias && (!previous || targetsEquivalentOpenKey)) {
      previous = alias;
      row = { ...row, id: alias.id, key: alias.key, category: alias.category };
    }
    if (previous && candidate.category !== previous.category && previous.id !== alias?.id &&
        !(previous.category === "design" && ["features", "constraints", "objective"].includes(candidate.category)) &&
        !(previous.category === "acceptance" && ["design", "constraints", "objective"].includes(candidate.category))) continue;
    const topic = decisionTopic(row);
    const evidenceTopic = timelineTopic(currentEvidence.map(({ quote }) => quote).join(" "));
    if (topic && evidenceTopic && topic.id !== evidenceTopic.id && evidenceTopic.id !== "delivery") continue;
    if (topic && previous && decisionTopic(previous)?.id && decisionTopic(previous)?.id !== topic.id) continue;
    if (!previous && topic) {
      const alternatives = prior.requirements.filter((decision) => decisionTopic(decision)?.id === topic.id);
      previous = alternatives.find(({ id }) => id === target?.id) ?? alternatives[0];
      if (previous) row = { ...row, id: previous.id, key: previous.key };
    }
    if (addressed.has(row.id) || priorConflicts.some(({ requirementIds }) => requirementIds.includes(row.id))) continue;
    if (affected.has(row.id) || affected.has(slugToId(candidate.key))) {
      if (row.id !== slugToId(candidate.key)) {
        for (const conflict of newConflicts) {
          conflict.requirementIds = conflict.requirementIds.map((id) => id === slugToId(candidate.key) ? row!.id : id);
        }
      }
      if (!previous) rows.set(row.key, row);
      continue;
    }
    if (previous && topic && row.status === "confirmed") {
      const dates = dateMentions(source.text);
      const evidenceDates = currentEvidence.flatMap(({ quote }) => dateMentions(quote));
      const oneMilestone = !/\b(?:launch|go live|design approval|development completion|pilot|beta)\b/i.test(source.text) ||
        dates.every(({ quote }) => currentEvidence.some((span) => span.quote.includes(quote)));
      if (oneMilestone && dates.some((date) => dates.some((other) => datesDisagree(date, other)))) {
        const spans = dates.map(({ quote }) => verifyEvidence({ sourceId: source.id, quote, occurrence: null }, sources))
          .filter((span) => span !== null);
        newConflicts.push({ id: `conflict-${source.id}-dates-${newConflicts.length}`, requirementIds: [row.id],
          explanation: "This answer supplies different dates for the same milestone.", evidence: combineEvidence([...previous.evidence, ...spans]) });
        affected.add(row.id);
        continue;
      }
      if (!evidenceDates.length && !/\b(?:today|tomorrow|(?:next|this) (?:mon|tues|wednes|thurs|fri|satur|sun)day|within \d+|\d{1,2}[/.-]\d{1,2}|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(currentEvidence.map(({ quote }) => quote).join(" "))) continue;
    }
    if (previous?.status === "confirmed") {
      const before = dateMentions(supportedText(previous));
      const after = dateMentions(supportedText(row));
      const sameDate = Boolean(topic && before.length && after.length &&
        before.every((date) => after.every((other) => !datesDisagree(date, other))));
      if (!row.reviewReason && !sameDate && !sameEvidence(previous, row)) {
        newConflicts.push({
          id: `conflict-${source.id}-changed-${newConflicts.length}`, requirementIds: [row.id],
          explanation: "This answer changes or rephrases a previously confirmed commitment. Review both sources before adopting it.",
          evidence: combineEvidence([...previous.evidence, ...row.evidence]),
        });
        affected.add(row.id);
      }
      continue;
    }
    if (!previous || row.status === "confirmed") rows.set(row.key, previous?.evidence.length
      ? { ...row, currentEvidenceCount: currentEvidence.length,
          evidence: combineEvidence([...currentEvidence, ...previous.evidence]) }
      : row);
  }
  newConflicts.push(...scopeConflicts([...rows.values()], source.id, [...priorConflicts, ...newConflicts], source.id));
  newConflicts.push(...budgetConflicts([...rows.values()], source.id, [...priorConflicts, ...newConflicts], source.id));
  const conflicts = [...priorConflicts, ...newConflicts];
  const requirements = distinctDecisions(markDisputed([...rows.values()], conflicts), knownIds, question.requirementId);
  const updated = requirements.find((row) => row.status === "confirmed" &&
    (row.id === question.requirementId || (target && decisionTopic(target) && decisionTopic(row)?.id === decisionTopic(target)?.id)) &&
    row.evidence.some(({ sourceId }) => sourceId === source.id));
  const resolved = Boolean(updated);
  const resolvedQuestions = deriveAnalysis(prior).questions.filter(({ status, id, requirementId }) =>
    status === "open" && (addressed.has(requirementId) || (resolved && id === question.id)));
  const outcome = newConflicts.length ? "conflict" : resolved ? "resolved" : "open";
  const clarification: Clarification = { ...source, kind: "clarification", questionId: question.id, question: question.text, outcome };
  return {
    ...prior, sources, requirements, conflicts, summary: groundedSummary(requirements, extraction.summary, sources), clarifications: [...prior.clarifications, clarification],
    resolved: [...prior.resolved.filter((old) => !resolvedQuestions.some(({ id }) => id === old.id)), ...resolvedQuestions.map((item): ClientQuestion => ({
      ...item, requirementId: item.id === question.id && updated ? updated.id : item.requirementId, status: "resolved",
    }))],
  };
}

export function deriveAnalysis(snapshot: AnalysisSnapshot, state = "") {
  const reviewed = snapshot.requirements.map((row): Requirement => isSemanticallyRejected(row.semanticAudit)
    ? { ...row, status: "unclear", needsReview: true }
    : row);
  const requirements = reconcileAuditedFeatureGaps(snapshot.requirements, reviewed);
  const summary = requirements.some((row) => isSemanticallyRejected(row.semanticAudit))
    ? groundedSummary(requirements, [], snapshot.sources) : snapshot.summary;
  snapshot = { ...snapshot, requirements, summary };
  const confirmed = snapshot.requirements.filter(({ status }) => status === "confirmed");
  const unresolved = snapshot.requirements.filter(({ status }) => status !== "confirmed");
  const risks = unresolved.map((row): Risk => {
    const conflict = snapshot.conflicts.find(({ requirementIds }) => requirementIds.includes(row.id));
    const conflictWording = conflict?.evidence.slice(0, 2).map(({ quote }) => `“${quote.trim().slice(0, 75)}”`).join(" or ");
    if (isSemanticallyRejected(row.semanticAudit) && !conflict) return {
      title: `${categoryLabel[row.category]} · ${plainDescription(row)}`,
      severity: impact[row.category],
      explanation: row.semanticAudit!.explanation,
      requirementIds: [row.id],
      action: "Review the extraction against the original source.",
    };
    const disputed = row.reviewReason?.includes("contradiction");
    return {
      title: `${categoryLabel[row.category]} · ${plainDescription(row)}`,
      severity: disputed ? "high" : impact[row.category],
      explanation: disputed ? row.reviewReason! : decisionRisk(row),
      requirementIds: [row.id],
      action: conflictWording ? `Which commitment applies: ${conflictWording}?` :
        row.question.trim() || (usabilityDecision(row)
          ? "Which user tasks should be easy to complete, and how will you evaluate them?"
          : `Could you confirm this project detail: ${plainDescription(row).replace(/[.!?]+$/, "")}?`),
    };
  }).sort((a, b) => priority[a.severity] - priority[b.severity]);
  const questions: ClientQuestion[] = [];
  const seenQuestions = new Set<string>();
  for (const risk of risks) {
    const row = unresolved.find(({ id }) => id === risk.requirementIds[0])!;
    if (isSemanticallyRejected(row.semanticAudit) &&
      !snapshot.conflicts.some(({ requirementIds }) => requirementIds.includes(row.id))) continue;
    let text = risk.action;
    if (seenQuestions.has(normalise(text)) && row.category === "design") {
      text = `For ${row.description.replace(/[.!?]+$/, "")}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
    }
    const fingerprint = normalise(text);
    if (seenQuestions.has(fingerprint)) continue;
    seenQuestions.add(fingerprint);
    questions.push({ id: questionId(row.key), text, priority: risk.severity, status: "open", requirementId: row.id });
  }
  const clarifications = snapshot.clarifications.map((answer) => answer.outcome === "resolved" &&
    snapshot.resolved.some((question) => question.id === answer.questionId &&
      requirements.some((row) => row.id === question.requirementId && isSemanticallyRejected(row.semanticAudit)))
    ? { ...answer, outcome: "review" as const } : answer);
  questions.push(...snapshot.resolved.filter(({ requirementId }) => confirmed.some(({ id }) => id === requirementId)));

  const checklistSeen = new Set<string>();
  const deliverables = confirmed.flatMap((row) => {
    const description = supportedText(row);
    const fingerprint = normalise(description);
    if (row.intent !== "required" || !deliverableCategories.includes(row.category) || !description || checklistSeen.has(fingerprint)) return [];
    checklistSeen.add(fingerprint);
    return [{ id: `deliverable-${row.key}`, description, requirementId: row.id, evidence: row.evidence, completed: false }];
  });

  const weight = (row: Requirement) => 3 - priority[impact[row.category]];
  const totalWeight = snapshot.requirements.reduce((total, row) => total + weight(row), 0);
  const confirmedWeight = confirmed.reduce((total, row) => total + weight(row), 0);
  const readiness = {
    percentage: totalWeight ? Math.round(100 * confirmedWeight / totalWeight) : 0,
    confirmed: confirmed.length,
    unclear: unresolved.filter(({ status }) => status === "unclear").length,
    missing: unresolved.filter(({ status }) => status === "missing").length,
    reasons: risks.slice(0, 4).map(({ title }) => title),
    actions: questions.filter(({ status }) => status === "open").slice(0, 3).map(({ text }) => text),
  };
  const dependencyReport = inspectDependencies(buildDependencyGraph(requirements));
  const dependencies = dependencyReport?.graph ?? null;
  const markdown = buildBrief(snapshot.title, snapshot.requirements, deliverables.map(({ description }) => description), snapshot.conflicts, snapshot.summary)
    + dependencySummary(dependencyReport);
  return { ...snapshot, clarifications, risks, questions, deliverables, readiness, dependencies, brief: { title: snapshot.title, markdown }, state };
}

const markdownText = (text: string) => text.replace(/[\t\r\n]+/g, " ").replace(/[\\<>&`*_\[\]]/g, "\\$&");

export function buildBrief(title: string, requirements: Requirement[], deliverables: string[], conflicts: Conflict[], summary = "") {
  const confirmed = requirements.filter(({ status, intent }) => status === "confirmed" && intent !== "optional" && intent !== "future");
  const section = (heading: string, lines: string[]) =>
    [`## ${heading}`, "", ...(lines.length ? lines.map((line) => `- ${markdownText(line)}`) : ["To be confirmed." ]), ""];
  const confirmedFor = (category: Category) => [
    ...confirmed.filter((row) => row.category === category && row.intent !== "excluded").map(supportedText),
    ...conflicts.flatMap(({ priorCommitment, evidence }) => priorCommitment?.category === category
      ? [`Current approved commitment · ${supportedText(priorCommitment)}`,
        ...evidence.slice(1).map(({ quote }) => `Pending proposal · ${quote}`)] : []),
  ];
  return [
    `# ${markdownText(title)}`, "", "AI-assisted working draft for human review.", "",
    ...section("Project overview", summary ? [summary] : confirmedFor("scope")),
    ...section("Project objective", confirmedFor("objective")),
    ...section("Confirmed requirements", confirmed.map(supportedText)),
    "## Deliverables", "", ...(deliverables.length ? deliverables.map((line) => `- [ ] ${markdownText(line)}`) : ["To be confirmed."]), "",
    ...section("Features", confirmedFor("features")),
    ...(requirements.some(({ intent, status }) => intent === "optional" && status === "confirmed") ?
      section("Optional features", requirements.filter(({ intent, status }) => intent === "optional" && status === "confirmed").map(supportedText)) : []),
    ...(requirements.some(({ intent, status }) => intent === "future" && status === "confirmed") ?
      section("Future scope", requirements.filter(({ intent, status }) => intent === "future" && status === "confirmed").map(supportedText)) : []),
    ...section("Design", confirmedFor("design")),
    ...section("Constraints", [...confirmedFor("constraints"), ...confirmedFor("integrations")]),
    ...section("Explicit exclusions", confirmed.filter(({ intent }) => intent === "excluded").map(supportedText)),
    ...section("Budget", confirmedFor("budget")),
    ...section("Timeline", confirmedFor("timeline")),
    ...section("Responsibilities", [...confirmedFor("responsibilities"), ...confirmedFor("hosting"), ...confirmedFor("revisions")]),
    ...section("Acceptance criteria", confirmedFor("acceptance")),
    "## Unresolved decisions", "",
    ...requirements.filter(({ status, semanticAudit }) => status !== "confirmed" && !isSemanticallyRejected(semanticAudit)).map((row) => `- To be confirmed · ${markdownText(plainDescription(row))}`),
    ...requirements.filter(({ semanticAudit }) => isSemanticallyRejected(semanticAudit)).map(
      (row) => `- Extraction needs review · ${markdownText(row.semanticAudit!.explanation)}`),
    ...(requirements.some(({ semanticAudit }) => semanticAudit?.verdict === "not_verified")
      ? ["", "Some grounded decisions could not be semantically verified. Review their source before using this draft."] : []),
    ...conflicts.filter(({ priorCommitment }) => !priorCommitment).map(({ evidence }) => `- Review conflicting wording · ${markdownText(evidence.map(({ quote }) => quote).join(" / "))}`),
  ].join("\n").trimEnd() + "\n";
}
