import { clauses, evidenceConcern, exactSpan, isInstructionEvidence } from "./coverage";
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
const currency = /(?:[₹$€£]|\b(?:INR|USD|EUR|GBP|Rs\.?))\s*(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)(?!\d|[,.]\d|\s*(?:k\b|lakh\b|crore\b|million\b|thousand\b))/gi;
const allocationDetails = /\b(?:including|of which|out of which|with)\b(?=[^;.!?]*(?:hosting|support|maintenance|design|development|testing|advertising|licensing|allocated|set aside))/i;
const alternative = /\b(?:or|between|range|around|about|roughly|approximately|up to|at least)\b|[–—]|\d\s*-\s*(?:[₹$€£]|\d)/i;
const revision = /\b(?:revis(?:ed|ion)|chang(?:ed|ing)|mov(?:ed|ing)|reschedul(?:ed|ing)|correct(?:ed|ion)|updated|instead of|rather than|now|new date)\b/i;
const transition = /\bfrom\b.*\bto\b|\b(?:was|initially|originally)\b.*\b(?:now|but|revised|changed)\b/i;
const reverseTransition = /\b(?:instead of|rather than)\b/i;
const uncertainWording = /\b(?:maybe|might|could|possibly|tentative(?:ly)?|proposed|estimate[ds]?|would|if|unless|depending|subject to|not|never|wrong|incorrect|reject\w*|disput\w*|unconfirmed|unclear|tbd|to be (?:confirmed|agreed|decided)|preferred|prefer|suggest\w*|example|option(?:al)?|aspirational)\b/i;

function amounts(text: string): Mention[] {
  return [...text.matchAll(currency)].map((match) => {
    const unit = match[0].slice(0, match[0].indexOf(match[1])).trim().toUpperCase().replace(/\.$/, "");
    const units: Record<string, string> = { "₹": "INR", RS: "INR", "$": "USD", "€": "EUR", "£": "GBP" };
    const [whole, fraction] = match[1].replaceAll(",", "").split(".");
    return { value: { amount: `${units[unit] ?? unit}:${whole.replace(/^0+(?=\d)/, "")}.${(fraction ?? "").padEnd(2, "0")}` },
      start: match.index, end: match.index + match[0].length };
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
  return parts;
}

function statements(source: Source, target?: Topic): Statement[] {
  return statementParts(source.text).flatMap((part) => {
    const text = part.text.trim();
    const absolute = part.start + part.text.indexOf(text);
    if (!text || text.length > 500) return [];
    const evidence = exactSpan(source, text, absolute);
    if (!evidence || isInstructionEvidence(evidence, source)) return [];
    let topic: Topic | undefined;
    let mentions: Mention[] = [];
    const budget = budgetLabel.exec(text);
    const milestone = timelineTopic(text);
    const prefix = /^(?:(?:please\s+)?(?:confirmed|use|make it|it is)\s*[:,]?\s*)?/i;
    const bareText = text.replace(prefix, "").replace(/,?\s+please$/i, "");
    const bareValue = !target ? [] : target.category === "budget" ? amounts(bareText) : dates(bareText);
    const bare = target && bareValue.length === 1 && bareValue[0].start === 0 && bareValue[0].end === bareText.length;
    if (budget || (bare && target.category === "budget")) {
      const details = allocationDetails.exec(text);
      const total = details ? text.slice(0, details.index) : text;
      if (allocatedBudget.test(total)) return [];
      topic = budgetTopic;
      mentions = amounts(total);
      // Currency figures preceding a budget label are accepted only in concise answers.
      if (budget && !target && mentions[0]?.start < budget.index) return [];
    } else if (milestone || (bare && target.category === "timeline")) {
      const fallback = target?.category === "timeline" && (!milestone || milestone.id === "delivery");
      topic = fallback ? target : milestone ? { id: milestone.id, category: "timeline", title: milestone.title ?? "Milestone date" } : undefined;
      mentions = dates(text);
    }
    if (!topic || !mentions.length) return [];
    if (topic.category === "timeline" && !bare && topic.id === "delivery" &&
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

function groups(source: Source, target?: Topic) {
  const byTopic = new Map<string, Statement[]>();
  for (const statement of statements(source, target)) {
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

const sourceConflict = "conflict-source-";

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

export function resolveSourceConflicts(rows: Map<string, Requirement>, conflicts: Conflict[], source: Source, target?: Requirement) {
  const targetTopic = target?.category === "budget" ? budgetTopic : target && decisionTopic(target);
  const directTarget = targetTopic && target ? { ...targetTopic, title: targetTopic.title ?? target.description, category: target.category as Topic["category"] } : undefined;
  const explicit = groups(source);
  const addressed = new Set<string>();
  const handled: Statement[] = [];
  const original: Evidence[] = [];
  const topics = new Set<string>();
  for (const conflict of conflicts) {
    if (!conflict.id.startsWith(sourceConflict)) continue;
    const row = [...rows.values()].find(({ id }) => conflict.requirementIds.includes(id));
    if (!row) continue;
    const topic = row.category === "budget" ? budgetTopic : decisionTopic(row);
    if (!topic) continue;
    topics.add(topic.id);
    const group = explicit.find(({ topic: other }) => other.id === topic.id) ??
      (row.id === target?.id && directTarget && !explicit.length ? groups(source, directTarget).find(({ topic: other }) => other.id === topic.id) : undefined);
    if (group) handled.push(...group.statements);
    original.push(...conflict.evidence);
    const current = group && singleCommitment(group, source);
    if (!current) continue;
    rows.set(row.key, { ...row, status: "confirmed", intent: "required", question: "",
      needsReview: false, reviewReason: null, currentEvidenceCount: 1,
      evidence: combineEvidence([current, ...row.evidence]),
    });
    addressed.add(row.id);
  }
  return {
    addressed,
    coveredBySourceConflict: (span: Evidence) =>
      handled.some((statement) => intersectsValue(span, statement)) || original.some((evidence) => overlaps(span, evidence)),
    handledTopic: (row: Requirement) => row.category === "budget"
      ? topics.has(budgetTopic.id) && !allocatedBudget.test([row.description, ...row.evidence.map(({ quote }) => quote)].join(" "))
      : topics.has(decisionTopic(row)?.id ?? ""),
  };
}
