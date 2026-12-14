import { budgetMeaning } from "./budget-meaning";
import { answerCommitment, currencyCode, currencyToken, inferBudgetCurrency, sameCommitment, type CommitmentAnswer } from "./commitment-answer";
import { clauses, evidenceConcern, exactSpan, isBudgetMaximum, isInstructionEvidence } from "./coverage";
import { combineEvidence, dateMentions, datesDisagree, decisionTopic, timelineTopic } from "./decisions";
import type { Conflict, Evidence, Requirement, Source } from "./models";

type DateValue = ReturnType<typeof dateMentions>[number];
type Topic = { id: string; title: string; category: "budget" | "timeline" };
type Value = { date: DateValue } | { amount: string };
type Mention = { value: Value; start: number; end: number };
type Statement = { topic: Topic; evidence: Evidence; mentions: Mention[]; allMentions: Mention[]; revised: boolean; uncertain: boolean };
type Group = { topic: Topic; statements: Statement[]; active: Statement[]; conflicting: boolean; revised: boolean };

const budgetTopic: Topic = { id: "project-budget", category: "budget", title: "Project budget" };
const budgetLabel = /\b(?:(?:final|total|overall|initial|previous|original|updated|revised)\s+)?(?:project\s+)?budget\b/i;
const allocatedBudget = /\b(?:hosting|support|maintenance|design|development|testing|advertising|marketing|licensing|travel|monthly|annual|per[- ]\w+|phase\s+\w+)\s+(?:(?:project\s+)?budget)\b|\bbudget\s+for\s+(?!the\s+(?:whole|full|entire)\s+project)/i;
const currency = new RegExp(`(?<![a-z])(${currencyToken})\\s*(\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?)(?!\\d|[,.]\\d|\\s*(?:k\\b|lakh\\b|crore\\b|million\\b|thousand\\b))`, "gi");
const allocationDetails = /\b(?:including|of which|out of which|with)\b(?=[^;.!?]*(?:hosting|support|maintenance|design|development|testing|advertising|licensing|allocated|set aside))/i;
const alternative = /\b(?:or|between|range|around|about|roughly|approximately|up to|at least)\b|[–—]|\d\s*-\s*(?:[₹$€£]|\d)/i;
const revision = /\b(?:revis(?:ed|ion)|chang(?:ed|ing)|mov(?:ed|ing)|reschedul(?:ed|ing)|correct(?:ed|ion)|updated|instead of|rather than|now|new date)\b/i;
const transition = /\bfrom\b.*\bto\b|\b(?:was|initially|originally)\b.*\b(?:now|but|revised|changed)\b/i;
const reverseTransition = /\b(?:instead of|rather than)\b/i;
const uncertainWording = /\b(?:maybe|might|could|possibly|tentative(?:ly)?|proposed|estimate[ds]?|would|if|unless|depending|subject to|not|never|wrong|incorrect|reject\w*|disput\w*|unconfirmed|unclear|tbd|to be (?:confirmed|agreed|decided)|preferred|prefer|suggest\w*|example|option(?:al)?|aspirational)\b/i;

function amounts(text: string): Mention[] {
  return [...text.matchAll(currency)].flatMap((match) => {
    const unit = currencyCode(match[1]);
    if (!unit || !/[₹$€£]/.test(match[1]) && !/^(?:INR|USD|EUR|GBP|Rs\.?)$/i.test(match[1]) && match[1] !== match[1].toUpperCase()) return [];
    const [whole, fraction] = match[2].replaceAll(",", "").split(".");
    return [{ value: { amount: `${unit}:${whole.replace(/^0+(?=\d)/, "")}.${(fraction ?? "").padEnd(2, "0")}` },
      start: match.index, end: match.index + match[0].length }];
  });
}

function dates(text: string): Mention[] {
  return dateMentions(text).map((date) => ({ value: { date }, start: date.index, end: date.index + date.quote.length }));
}

function disagrees(a: Mention, b: Mention) {
  if ("date" in a.value && "date" in b.value) return datesDisagree(a.value.date, b.value.date);
  return "amount" in a.value && "amount" in b.value && a.value.amount !== b.value.amount;
}

function statementParts(text: string) {
  // A conjunction followed by a fresh labelled obligation starts a separate statement.
  // Commas in amounts and calendar dates remain part of their value.
  const parts: { text: string; start: number }[] = [];
  for (const clause of clauses(text)) {
    let start = 0;
    const separators = /(?:,\s*(?:and\s+)?|\s+and\s+)(?=(?:(?:the|our|a)\s+)?(?:(?:final|total|overall|initial|updated|revised|new|public|project)\s+)*(?:budget|hosting budget|support budget|design approval|development|testing|qa|delivery|launch|go live|hand[ -]?off)\b)/gi;
    for (const boundary of clause.text.matchAll(separators)) {
      parts.push({ text: clause.text.slice(start, boundary.index), start: clause.start + start });
      start = boundary.index + boundary[0].length;
    }
    parts.push({ text: clause.text.slice(start), start: clause.start + start });
  }
  return parts.filter(({ text }) => /\S/.test(text));
}

function statements(source: Source): Statement[] {
  return statementParts(source.text).flatMap((part) => {
    const text = part.text.trim();
    const absolute = part.start + part.text.indexOf(text);
    if (!text || text.length > 500 || isBudgetMaximum(text)) return [];
    if (budgetLabel.test(text) && ["Maximum budget", "Minimum budget", "Estimated budget", "Recurring charge"].includes(budgetMeaning(text) ?? "")) return [];
    const evidence = exactSpan(source, text, absolute);
    if (!evidence || isInstructionEvidence(evidence, source)) return [];
    let topic: Topic | undefined;
    let mentions: Mention[] = [];
    const budget = budgetLabel.exec(text);
    const milestone = timelineTopic(text);
    if (budget) {
      const details = allocationDetails.exec(text);
      const total = details ? text.slice(0, details.index) : text;
      if (allocatedBudget.test(total)) return [];
      topic = budgetTopic;
      mentions = amounts(total);
      if (mentions[0]?.start < budget.index) return [];
    } else if (milestone) {
      topic = { id: milestone.id, category: "timeline", title: milestone.title ?? "Milestone date" };
      mentions = dates(text);
    }
    if (!topic || !mentions.length) return [];
    if (topic.category === "timeline" && topic.id === "delivery" &&
        !/\b(?:deliver\w*|hand[ -]?(?:off|over)|deadline|(?:complete[ds]?|finish(?:ed)?)\s+(?:by|on))\b/i.test(text)) return [];
    const revised = revision.test(text);
    const valueGap = mentions.length === 2 ? text.slice(mentions[0].end, mentions[1].start) : "";
    const explicitReplacement = /\b(?:revised|changed|moved|rescheduled|updated|corrected)\s+to\b/i.test(valueGap);
    const changesValue = revised && (transition.test(text) || explicitReplacement || reverseTransition.test(text));
    const selected = changesValue ? [reverseTransition.test(text) ? mentions[0] : mentions.at(-1)!] : mentions;
    const range = topic.category === "budget" && (alternative.test(text) ||
      /^\s*(?:to|through)\s*$/i.test(valueGap));
    const questioned = /^\s*(?:is|was|can|could|would|should|what|which|why|when|how|do|does|did|will)\b/i.test(text) ||
      source.text.slice(evidence.end).trimStart().startsWith("?");
    const capOrRange = !changesValue && range && !/\bor\b/i.test(text);
    const absoluteMentions = (values: Mention[]) => values.map((mention) =>
      ({ ...mention, start: absolute + mention.start, end: absolute + mention.end }));
    return [{ topic, evidence, allMentions: absoluteMentions(mentions),
      mentions: capOrRange ? [] : absoluteMentions(selected),
      revised: changesValue || (revised && mentions.length === 1),
      uncertain: questioned || uncertainWording.test(text) || Boolean(evidenceConcern(evidence, source, "required")) ||
        (range && !changesValue && /\bor\b/i.test(text)) ||
        (topic.category === "timeline" && /\b(?:between|earliest|window|around|approximately)\b/i.test(text)),
    }];
  });
}

function groups(source: Source) {
  const byTopic = new Map<string, Statement[]>();
  for (const statement of statements(source)) {
    const id = statement.topic.id;
    byTopic.set(id, [...(byTopic.get(id) ?? []), statement]);
  }
  return [...byTopic.values()].map((entries): Group => {
    const lastRevision = entries.findLastIndex((statement) => statement.revised && !statement.uncertain);
    const active = entries.slice(Math.max(0, lastRevision));
    const mentions = active.flatMap((statement) => statement.mentions);
    return {
      topic: entries[0].topic, statements: entries, active,
      conflicting: mentions.some((mention, index) => mentions.slice(index + 1).some((other) => disagrees(mention, other))),
      revised: lastRevision >= 0,
    };
  });
}

export function budgetCeilingConflicts(rows: Requirement[], existing: Conflict[], batch: string, answerId?: string): Conflict[] {
  const values = rows.flatMap((row) => {
    if (row.status !== "confirmed" || row.intent !== "required" || row.category !== "budget") return [];
    const span = row.evidence[0];
    if (!span) return [];
    const ceiling = isBudgetMaximum(span.quote);
    if (!ceiling && !/^(?:the |our )?(?:(?:approved|agreed|final|total|overall|project) )*budget is\s+(?:[₹$€£]|INR\b|USD\b|EUR\b|GBP\b)\s*\d+(?:[,.]\d+)*[.!]?$/i.test(span.quote.trim())) return [];
    const mention = amounts(span.quote)[0];
    if (!mention || !("amount" in mention.value)) return [];
    const [unit, value] = mention.value.amount.split(":");
    return [{ row, span, ceiling, unit, cents: BigInt(value.replace(".", "")) }];
  });
  const result: Conflict[] = [];
  for (const cap of values.filter(({ ceiling }) => ceiling)) {
    for (const price of values.filter(({ ceiling }) => !ceiling)) {
      const ids = [cap.row.id, price.row.id];
      if (cap.unit !== price.unit || cap.cents >= price.cents ||
        (answerId && cap.span.sourceId !== answerId && price.span.sourceId !== answerId) ||
        [...existing, ...result].some(({ requirementIds }) => ids.every((id) => requirementIds.includes(id)))) continue;
      result.push({ id: `conflict-${batch}-budget-ceiling-${result.length}`, requirementIds: ids,
        explanation: "The stated project budget exceeds the explicit maximum.", evidence: [cap.span, price.span] });
    }
  }
  return result;
}

const overlaps = (a: Evidence, b: Evidence) => a.sourceId === b.sourceId && a.start < b.end && b.start < a.end;
const intersectsValue = (span: Evidence, statement: Statement) => span.sourceId === statement.evidence.sourceId &&
  (statement.allMentions.some(({ start, end }) => span.start < end && span.end > start) ||
    (!statement.mentions.length && overlaps(span, statement.evidence)));

function belongs(row: Requirement, group: Group) {
  if (row.evidence.length) return row.evidence.some((span) => group.statements.some((statement) => intersectsValue(span, statement)));
  if (row.category !== group.topic.category) return false;
  return group.topic.category === "timeline" ? decisionTopic(row)?.id === group.topic.id
    : /\bbudget\b/i.test(row.description) && !allocatedBudget.test(row.description);
}

export const sourceConflict = "conflict-source-";

export function reconcileCommitments(rows: Requirement[], source: Source, modelConflicts: Conflict[]) {
  const sourceGroups = groups(source);
  const replaced = new Set<string>();
  const conflicts: Conflict[] = [];
  const added: Requirement[] = [];
  const labels = new Map<string, string>();
  for (const group of sourceGroups) {
    const related = rows.filter((row) => belongs(row, group));
    const grounded = related.some((row) => row.category === group.topic.category && row.evidence.length);
    const current = group.revised && !group.conflicting ? singleCommitment(group, source) : undefined;
    if (!group.conflicting && !current && grounded) {
      for (const row of related) {
        if (row.category === "timeline" && row.evidence.length && decisionTopic(row)?.id !== group.topic.id &&
            sourceGroups.filter((other) => belongs(row, other)).length === 1) labels.set(row.id, group.topic.title);
      }
      continue;
    }
    // A range remains a single review item when the model omitted it.
    related.forEach(({ id }) => replaced.add(id));
    const existing = related.find((row) => row.category === group.topic.category &&
      !added.some((decision) => decision.id === row.id));
    let key = existing?.key ?? `source-${group.topic.id}`;
    for (let suffix = 2; !existing && (rows.some((row) => row.key === key) || added.some((row) => row.key === key)); suffix++) {
      key = `source-${group.topic.id}-${suffix}`;
    }
    const id = `decision-${key}`;
    const evidence = combineEvidence([...(current ? [current] : []), ...group.statements.map((statement) => statement.evidence)]);
    const label = group.topic.title.toLowerCase();
    const explanation = group.topic.category === "budget"
      ? "The source names different amounts for the total project budget."
      : "The source gives different dates for the same milestone.";
    added.push({ key, id, category: group.topic.category, description: group.topic.title, evidence,
      status: current ? "confirmed" : "unclear", intent: current ? "required" : "undecided",
      explanation: "", question: current ? "" : `What is the agreed ${label}?`, needsReview: !current,
      reviewReason: group.conflicting ? "The source contains a potential contradiction. Confirm which commitment applies."
        : current ? null : "Review this source statement before recording the commitment.",
      ...(current && { currentEvidenceCount: 1 }),
    });
    if (group.conflicting) conflicts.push({ id: sourceConflict + id, requirementIds: [id], evidence, explanation });
  }
  // Model conflict proposals still apply outside independently understood obligations.
  // Within them, the source determines whether this is one conflict, a correction or separate topics.
  const allocationSpans = statementParts(source.text).flatMap(({ text, start }) => {
    const detail = budgetLabel.test(text) && allocationDetails.exec(text);
    if (detail) return [{ start: start + detail.index, end: start + text.length }];
    return allocatedBudget.test(text) && amounts(text).length ? [{ start, end: start + text.length }] : [];
  });
  const remaining = modelConflicts.filter((conflict) => {
    const covered = conflict.evidence.map((quote) => sourceGroups.filter((group) =>
      group.statements.some((statement) => intersectsValue(quote, statement))));
    const separatesAllocations = covered.some(([group]) => group?.topic.id === budgetTopic.id) &&
      covered.some((matches, index) => !matches.length && allocationSpans.some(({ start, end }) =>
        conflict.evidence[index].start >= start && conflict.evidence[index].end <= end)) &&
      covered.every((matches, index) => matches[0]?.topic.id === budgetTopic.id ||
        allocationSpans.some(({ start, end }) => conflict.evidence[index].start >= start && conflict.evidence[index].end <= end));
    if (separatesAllocations) return false;
    return !covered.every((matches) => matches.length === 1) ||
      covered.some(([group]) => group.active.some((statement) => statement.uncertain) &&
        !group.conflicting && !group.revised);
  });
  const kept = rows.filter(({ id }) => !replaced.has(id)).map((row) => {
    const description = labels.get(row.id);
    return description ? { ...row, description, question: "" } : row;
  });
  return { rows: [...kept, ...added], conflicts: [...remaining, ...conflicts] };
}

function singleCommitment(group: Group, source: Source) {
  if (group.conflicting || group.active.some((statement) => statement.uncertain || statement.mentions.length !== 1)) return undefined;
  const statement = group.active.at(-1);
  if (!statement) return undefined;
  if (statement.allMentions.length === 1) return statement.evidence;
  const { start, end } = statement.mentions[0];
  return exactSpan(source, source.text.slice(start, end), start) ?? undefined;
}

const projectBudgetSubject = /\bbudget\b/i;

function explicitProposal(text: string) {
  return /^(?:(?:the client (?:has )?)?propos(?:es|ed) (?:changing|moving|revising) (?:the )?(?:(?:approved|agreed|confirmed|current) )?(?:(?:total|project) )*(?:budget|delivery date|deadline|launch date) to|(?:(?:the|our) )?proposed (?:(?:new|revised|updated|total|overall|project|final) )*(?:budget|delivery date|deadline|launch date) (?:is|would be))\s+/i.exec(text);
}

export function commitmentTopic(row: Requirement): { id: string; category: "budget" | "timeline" } | undefined {
  if (row.category === "budget") return budgetTopic;
  const topic = row.category === "timeline" && decisionTopic(row);
  return topic ? { id: topic.id, category: "timeline" } : undefined;
}

export function isEquivalentCommitment(row: Requirement, sources: Source[], answer: Source) {
  const active = row.evidence[0];
  const [part, ...rest] = statementParts(answer.text);
  if (!active || !part || rest.length) return false;
  const text = part.text.trim();
  const offset = answer.text.indexOf(text);
  const span = exactSpan(answer, text, offset);
  if (!span) return false;
  const supplied = adjudicableCommitment(row, span, [answer], true);
  const effective = adjudicableCommitment(row, active, sources, true);
  if (supplied && effective) return sameCommitment(supplied.values, effective.values);
  const date = effective?.values[0];
  if (row.category !== "timeline" || effective?.values.length !== 1 || !date || "unit" in date) return false;
  const short = text.replace(/^(?:please )?use\s+/i, "").replace(/[.!]$/, "");
  const shorthand = dateMentions(short).find(({ quote, year }) => quote === short && year === null);
  if (!shorthand || datesDisagree(shorthand, date)) return false;
  return !row.evidence.some(({ quote }) => dateMentions(quote).some((other) =>
    other.year !== null && !datesDisagree(shorthand, other) && datesDisagree(other, date)));
}

export function adjudicableCommitment(row: Requirement, span: Evidence, sources: Source[], proposed = false, currencyContext?: { unit?: string }) {
  const origin = sources.find(({ id }) => id === span.sourceId);
  if (!origin || origin.text.slice(span.start, span.end) !== span.quote || isInstructionEvidence(span, origin) ||
      /^\s*(?:\?|(?:but\s+|however\s+|,\s*)?(?:only if|if|unless|provided that|subject to)\b)/i
        .test(origin.text.slice(span.end))) return;
  const text = span.quote.trim().replace(/[.!]$/, "");
  const meaning = budgetMeaning(text);
  if (row.category === "budget" && (allocatedBudget.test(text) ||
      ["Maximum budget", "Minimum budget", "Estimated budget", "Budget allocation", "Recurring charge"].includes(meaning ?? ""))) return;
  const topic = commitmentTopic(row);
  if (!topic) return;
  const proposal = proposed && origin.kind === "clarification" ? explicitProposal(text) : null;
  if (proposal && (row.category === "budget" ? !projectBudgetSubject.test(proposal[0]) :
    timelineTopic(proposal[0])?.id !== topic.id)) return;
  const neutral = proposal ? text.slice(proposal[0].length) : text;
  const supplied = { ...origin, text: neutral };
  // Prior inactive values may have other currencies. Only the active quote or its
  // normalized display can supply the default for a bare new amount.
  const context = row.evidence[0];
  const inferred = currencyContext ? currencyContext.unit : inferBudgetCurrency(context && row.commitmentDisplay
    ? [{ ...context, quote: row.commitmentDisplay }] : context ? [context] : []);
  const parsed = answerCommitment(supplied, [{ text: neutral, start: 0 }],
    topic, true, inferred).current;
  return parsed && { ...parsed, evidence: span, display: parsed.display ?? (proposal ? neutral : undefined) };
}

export function respectsBudgetCeiling(selected: Pick<CommitmentAnswer, "values">, rows: Requirement[]) {
  const value = selected.values.at(-1);
  if (!value || !("unit" in value)) return true;
  return !rows.some((row) => {
    const quote = row.evidence[0]?.quote.trim().replace(/[.!]$/, "");
    if (row.category !== "budget" || row.status !== "confirmed" || row.intent !== "required" ||
        !quote || !isBudgetMaximum(quote)) return false;
    const limit = amounts(quote)[0]?.value;
    if (!limit || !("amount" in limit)) return false;
    const [unit, total] = limit.amount.split(":");
    return value.unit === unit && value.cents > BigInt(total.replace(".", ""));
  });
}

export function resolveSourceConflicts(
  rows: Map<string, Requirement>, conflicts: Conflict[], sources: Source[], source: Source, target?: Requirement,
) {
  const parts = statementParts(source.text);
  const addressed = new Set<string>();
  const cleared = new Set<string>();
  const introduced: Conflict[] = [];
  const handled: Evidence[] = [];
  const topics = new Set<string>();
  const allRows = [...rows.values()];
  for (const row of allRows) {
    const related = conflicts.filter(({ requirementIds }) => requirementIds.includes(row.id));
    const sourceDispute = related.find(({ id }) => id.startsWith(sourceConflict));
    const tracked = row.status === "confirmed" && row.intent === "required" &&
      (row.category === "budget" || row.category === "timeline") && Boolean(row.currentEvidenceCount);
    if (!sourceDispute && !tracked) continue;
    const topic = commitmentTopic(row);
    if (!topic) continue;
    const inferred = topic.category === "budget" ? inferBudgetCurrency([...row.evidence, ...(sourceDispute?.evidence ?? [])]) : undefined;
    const targeted = row.id === target?.id;
    const { current, evidence, conflicting } = answerCommitment(source, parts, topic, targeted, inferred);
    if (sourceDispute) {
      topics.add(topic.id);
      handled.push(...sourceDispute.evidence, ...evidence);
      if (!current || !respectsBudgetCeiling(current, allRows)) continue;
      const priorAttempts = new Set(sources.filter((item) => item.questionId === `question-${row.key}`).map(({ id }) => id));
      for (const conflict of conflicts) {
        const linkedElsewhere = conflict.requirementIds.some((id) => id !== row.id && allRows.some((other) => other.id === id));
        const sameDispute = conflict.evidence.some((span) => sourceDispute.evidence.some((original) => overlaps(span, original))) &&
          conflict.evidence.every((span) => priorAttempts.has(span.sourceId) || sourceDispute.evidence.some((original) => overlaps(span, original)));
        if (conflict.id === sourceDispute.id || (!linkedElsewhere && (related.includes(conflict) || sameDispute))) cleared.add(conflict.id);
      }
      rows.set(row.key, { ...row, status: "confirmed", intent: "required", question: "",
        needsReview: false, reviewReason: null, currentEvidenceCount: 1, commitmentDisplay: current.display,
        evidence: combineEvidence([current.evidence, ...row.evidence, ...sourceDispute.evidence, ...evidence]),
      });
      addressed.add(row.id);
      continue;
    }
    const proposals = parts.flatMap(({ text, start }) => {
      const exact = text.trim();
      const span = explicitProposal(exact) && exactSpan(source, exact, start + text.indexOf(exact));
      const parsed = span && adjudicableCommitment(row, span, [source], true);
      return parsed ? [parsed] : [];
    });
    if (!evidence.length && !proposals.length) continue;
    const active = row.evidence[0];
    const activeSource: Source = { id: active.sourceId, kind: "clarification", questionId: null, text: row.commitmentDisplay ? `Approved budget range: ${row.commitmentDisplay}` : active.quote };
    const effective = adjudicableCommitment(row, active, sources, true)
      ?? answerCommitment(activeSource, [{ text: activeSource.text, start: 0 }], topic, true, inferred).current;
    if (!effective) continue;
    topics.add(topic.id);
    handled.push(...evidence, active, ...proposals.map(({ evidence }) => evidence));
    const alternatives = proposals.filter(({ values }) => !sameCommitment(values, effective.values));
    const competing = conflicting ? evidence : current && !sameCommitment(current.values, effective.values) ? [current.evidence] : [];
    if (conflicting || (current && !sameCommitment(current.values, effective.values)) || alternatives.length) {
      // Older alternatives on this same decision are historical. A provider may
      // cite them when reporting the new dispute, so fold that report into this one.
      handled.push(...row.evidence);
      introduced.push({ id: `${sourceConflict}${row.id}-${source.id}`, requirementIds: [row.id],
        explanation: "The latest answer conflicts with the currently confirmed commitment.",
        evidence: combineEvidence([active, ...competing, ...alternatives.map(({ evidence }) => evidence)]), priorCommitment: row });
    }
  }
  return {
    addressed, cleared, introduced,
    coveredBySourceConflict: (span: Evidence) => handled.some((evidence) => overlaps(span, evidence)),
    handledTopic: (row: Requirement) => row.category === "budget"
      ? topics.has(budgetTopic.id) && !allocatedBudget.test([row.description, ...row.evidence.map(({ quote }) => quote)].join(" ")) &&
        !row.evidence.some(({ quote }) => ["Maximum budget", "Minimum budget", "Estimated budget", "Recurring charge"].includes(budgetMeaning(quote) ?? ""))
      : topics.has(decisionTopic(row)?.id ?? ""),
  };
}
