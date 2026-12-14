import type { AnalysisSnapshot } from "./analysis";
import { adjudicableCommitment, commitmentTopic, sourceConflict } from "./commitments";
import { clauses, evidenceConcern, explicitNonCurrentScope, exactSpan, isInstructionEvidence } from "./coverage";
import { combineEvidence, dateMentions, normalise } from "./decisions";
import { verifyEvidence } from "./evidence";
import { requirementSchema, type ClientQuestion, type Evidence, type Extraction, type Requirement, type Source } from "./models";
import { wordsToNumber } from "./number-words";
import { role } from "./permission-coverage";
import { planningDecisionTopics } from "./planning-coverage";

type Interpretation = { description: string; intent: "required" | "excluded" | "optional" | "future"; supporting?: Evidence[]; valueKey?: string };
type PartialInterpretation = { description: string; followUp: string };
type Context = { question: ClientQuestion; target: Requirement; snapshot: AnalysisSnapshot };

const undecided = /^(?:maybe|not sure|i(?:'m| am) not sure|we(?:'re| are) not sure|whatever (?:is best|you think)|unsure|tbd|to be (?:decided|determined))$/i;
const openBinary = /^(?:yes|no|yes,? include it|no,? exclude it|include it|exclude it|not required|not needed|not now|later|optional|yes,? it(?:'s| is) optional|it(?:'s| is) optional)$/i;
const uncertainty = /\b(?:maybe|not sure|haven't decided|have not decided|either|perhaps|tbd|to be decided|whatever is best|around|roughly|possibly|approximately)\b/i;
const shortDatesWithNoYear = /^(?:use )?(?:soon|asap|next month|next year|\d{1,2}[/.\-]\d{1,2}(?:[/.\-]\d{2,4})?)$/i;
const unqualifiedBudget = /^(?:use )?(?:\d[\d,.]*(?:\s*k)?|[a-z -]+)$/i;
const answerList = /\s*(?:,\s*(?:and\s+)?|\s+and\s+|\r?\n\s*(?:[-*•]\s+|\d+[.)]\s+)?)\s*/i;
const labelText = /^[\p{L}\p{N}][\p{L}\p{N} _/-]{0,48}$/u;
const unique = (values: string[]) => values.filter((value, index) =>
  values.findIndex((other) => normalise(value) === normalise(other)) === index);
const listKey = (values: string[]) => JSON.stringify(unique(values).map(normalise).sort());
const clean = (text: string) => text.trim().replace(/[.!]+$/, "");
const asList = (text: string) => text.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, "").split(answerList).map(clean);
const sentenceCase = (text: string) => text.replace(/^[a-z](?=[a-z]|\s)/, (letter) => letter.toUpperCase());
const channels = new Map(Object.entries({
  email: "Email", "e mail": "Email", "email notification": "Email", "email notifications": "Email",
  sms: "SMS", "sms notification": "SMS", "sms notifications": "SMS", "sms alert": "SMS", "sms alerts": "SMS",
  "text message": "SMS", "text messages": "SMS",
  whatsapp: "WhatsApp", "whats app": "WhatsApp", push: "Push notifications", "push notification": "Push notifications",
  "push notifications": "Push notifications", "in app": "In-app notifications", "in app notification": "In-app notifications",
  "in app notifications": "In-app notifications", "in app alert": "In-app notifications", "in app alerts": "In-app notifications",
  "email alert": "Email", "email alerts": "Email",
  slack: "Slack", teams: "Microsoft Teams", "microsoft teams": "Microsoft Teams",
}));

type ScopeQuestionInfo = { kind: "confirm-optional" | "confirm-future" | "binary-inclusion"; subject: string };

const cleanScopeSubject = (subject: string) =>
  subject.trim().replace(/^(?:an?|the)\s+/i, "").replace(/[.!?]+$/, "");

function scopeQuestionInfo(question: string, target?: Requirement): ScopeQuestionInfo | undefined {
  const detailMatch = /^(?:Could you confirm this project detail:\s*(.+)|What should the brief record for [“"](.+)[”"])\??$/i.exec(question);
  if (detailMatch) {
    const inner = (detailMatch[1] ?? detailMatch[2]).trim().replace(/[.!?]+$/, "");
    const nonCurrent = explicitNonCurrentScope(inner);
    const optionalMatch = /^(.+?)\s+(?:is|are|will be|can be|may be)\s+(?:an?\s+)?(?:explicitly\s+)?optional\b/i.exec(inner);
    const futureMatch = /^(.+?)\s+(?:may|might|could|can|will)\s+be\s+(?:added|included|introduced|implemented)\s+(?:later|in|next)\b/i.exec(inner)
      ?? /^(.+?)\s+(?:is|are)\s+(?:for\s+)?(?:future scope|a (?:later|future) (?:phase|release))\b/i.exec(inner);
    if (nonCurrent?.intent === "optional" || optionalMatch) {
      const subject = cleanScopeSubject(optionalMatch?.[1] ?? inner);
      if (subject && subject.length <= 130) return { kind: "confirm-optional", subject };
    }
    if (nonCurrent?.intent === "future" || futureMatch) {
      const subject = cleanScopeSubject(futureMatch?.[1] ?? inner);
      if (subject && subject.length <= 130) return { kind: "confirm-future", subject };
    }
  }
  const directOptional = /^(?:Is|Are)\s+(.+?)\s+(?:explicitly\s+)?optional(?:\s+for\s+(?:now|(?:the )?(?:current|first|initial)\s+(?:release|phase|scope)))?\?$/i.exec(question);
  if (directOptional && !/\b(?:or|unless|except|whether)\b/i.test(directOptional[1])) {
    const subject = cleanScopeSubject(directOptional[1]);
    if (subject && subject.length <= 130) return { kind: "confirm-optional", subject };
  }
  const directFuture = /^(?:Is|Are)\s+(.+?)\s+(?:for|deferred to)\s+(?:a\s+)?(?:future|later)\s+(?:release|phase|scope)\?$/i.exec(question);
  if (directFuture && !/\b(?:or|unless|except|whether)\b/i.test(directFuture[1])) {
    const subject = cleanScopeSubject(directFuture[1]);
    if (subject && subject.length <= 130) return { kind: "confirm-future", subject };
  }
  const match = /^(?:Should (.+?) be included|Should (?:we|the (?:project|app|site|system|portal)) include (.+?)|Do you (?:need|want) (.+?)) in (?:(?:the )?current|this) (?:release|scope)\?$/i.exec(question);
  const subject = match?.slice(1).find(Boolean);
  if (subject && /^[\p{L}\p{N}][\p{L}\p{N} /&-]{0,130}$/u.test(subject) &&
      !/\b(?:or|and|not|except|unless|if|also|instead|both|only)\b/i.test(subject)) {
    return { kind: "binary-inclusion", subject };
  }
  if (target && (target.intent === "optional" || target.intent === "future") &&
      !/\b(?:or|unless|except|whether|which|when|what|how)\b/i.test(question)) {
    const fallbackSubject = cleanScopeSubject(target.description
      .replace(/\s+(?:is|are|will be|can be|may be)\s+(?:an?\s+)?(?:explicitly\s+)?optional.*$/i, "")
      .replace(/\s+(?:may|might|could|can|will)\s+be\s+(?:added|included).*$/i, ""));
    if (fallbackSubject && fallbackSubject.length <= 130) {
      return { kind: target.intent === "optional" ? "confirm-optional" : "confirm-future", subject: fallbackSubject };
    }
  }
}

function binarySubject(question: string) {
  const info = scopeQuestionInfo(question);
  return info?.kind === "binary-inclusion" ? info.subject : undefined;
}

function isBinaryQuestion(question: string, target?: Requirement) {
  return Boolean(scopeQuestionInfo(question, target)) ||
    (/^(?:am|is|are|do|does|should|will|can|must|would|has|have|may)\b[^?!;]+\?$/i.test(question) &&
    !/\b(?:and|or|unless|except|if|whether|which)\b/i.test(question));
}

function scopeInterpretation({ kind, subject }: ScopeQuestionInfo, text: string): Interpretation | undefined {
  // Interpret scope answers using the question's framing so "yes" confirms
  // optional status when asked about optionality, or approves current scope
  // when asked about inclusion.
  const simple = normalise(text);
  const name = normalise(subject);
  const optionalAnswers = [
    "optional", "it is optional", "its optional", "this is optional", "keep it optional",
    "leave it optional", "mark it optional", "confirm optional", "confirm it is optional",
    "yes optional", "yes it is optional", "yes its optional", "yes this is optional",
    "yes keep it optional", `${name} is optional`, `yes ${name} is optional`,
  ];
  if (optionalAnswers.includes(simple) ||
      (kind === "confirm-optional" && ["yes", "correct", "agreed", "confirmed", "confirm"].includes(simple))) {
    return { description: `${sentenceCase(subject)} is optional.`, intent: "optional", valueKey: `optional:${name}` };
  }
  const includeAnswers = [
    "include it", "yes include it", "include", "make it required", "yes make it required",
    "make it mandatory", "require it", "include it in the current release", "include it in this release",
    "include in current release", "include in the current release", "add it to current scope",
    "add it to the current release", `include ${name}`, `yes include ${name}`,
    `include ${name} in the current release`, `include ${name} in this release`,
  ];
  if (includeAnswers.includes(simple) || (kind === "binary-inclusion" && simple === "yes")) {
    return { description: `Include ${subject} in the current release.`, intent: "required", valueKey: `required:${name}` };
  }
  const excludeAnswers = [
    "exclude it", "no exclude it", "exclude", "do not include", "do not include it",
    "dont include it", "not required", "no not required", "not needed", "no not needed",
    "skip it", "omit it", "remove it", "not now",
    `exclude ${name}`, `no exclude ${name}`, `do not include ${name}`, `dont include ${name}`,
  ];
  if (excludeAnswers.includes(simple) || (kind === "binary-inclusion" && simple === "no")) {
    return { description: `Exclude ${subject} from the current release.`, intent: "excluded", valueKey: `excluded:${name}` };
  }
  const futureAnswers = [
    "later", "defer", "defer it", "future", "future scope", "for future scope",
    "next phase", "next release", "next year", "phase 2", "phase two", "later phase", "later release",
    "yes it is future scope", "yes future scope",
    `defer ${name}`, `defer ${name} to a future release`, `defer ${name} to future scope`,
  ];
  if (futureAnswers.includes(simple) ||
      (kind === "confirm-future" && ["yes", "correct", "agreed", "confirmed", "confirm"].includes(simple))) {
    return { description: `Defer ${subject} to future scope.`, intent: "future", valueKey: `future:${name}` };
  }
}

function roleKey(text: string) {
  return role(text).replace(/(?:ies|([^s])s)$/g, (_match, previous: string | undefined) => previous ? previous : "y");
}

function declaredRoles(snapshot: AnalysisSnapshot) {
  const verified = snapshot.requirements.filter(({ semanticAudit, status }) => status === "confirmed" && semanticAudit?.verdict === "supported")
    .flatMap((row) => row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length));
  const groups = snapshot.sources.flatMap((source) => clauses(source.text).flatMap(({ text, start }) => {
    const names = /\b(?:user\s+)?(?:roles|user\s+types|user\s+groups|personas)(?:\s+(?:for|of|in)\s+(?:the\s+)?[\w -]{1,35})?\s*(?::|are\s+|include\s+)(.+)$/i.exec(text)?.[1];
    const evidence = names && exactSpan(source, text, start);
    if (!names || !evidence || evidenceConcern(evidence, source, "required") || isInstructionEvidence(evidence, source) ||
        (source.kind !== "request" && !verified.some((span) => span.sourceId === evidence.sourceId && span.start <= start && span.end >= evidence.end))) return [];
    return [asList(names)];
  })).filter((names) => names.length >= 2 && names.length <= 12 && names.every((name) => labelText.test(name) && !uncertainty.test(name)));
  // Scope words such as "both" require a single established role set.
  if (groups.length && new Set(groups.map((group) => listKey(group.map(roleKey)))).size === 1) return groups[0];
  return [];
}

function recipientInterpretation(text: string, subject: string, snapshot: AnalysisSnapshot): Interpretation | undefined {
  const unwrapped = text
    .replace(/^(?:send|route|deliver|forward)\s+(?:(?:the\s+)?[\w -]{1,40}\s+)?to\s+/i, "")
    .replace(/\s+(?:should|must|will)\s+(?:receive|get)\s+(?:(?:the\s+)?[\w -]{1,40}|them|it)$/i, "");
  const named = unwrapped.replace(/\s+only$/i, "").replace(/^only\s+/i, "");
  const exclusive = named !== unwrapped;
  const roles = declaredRoles(snapshot);
  if (/^(?:all users|everyone|both(?: roles)?)$/i.test(named)) {
    if (!exclusive && roles.length && (!/^both/i.test(named) || roles.length === 2)) {
      const both = /^both/i.test(named);
      return { description: `Recipients for ${subject}: ${both ? "both roles" : "all users"} (${roles.join(" and ")}).`,
        intent: "required", valueKey: both ? listKey(roles) : "all users" };
    }
    return;
  }
  const names = asList(named).map((value) => {
    const matches = roles.filter((known) => roleKey(known) === roleKey(value));
    return matches.length === 1 ? matches[0] : undefined;
  });
  if (names.length && names.every((name) => name !== undefined)) {
    // A direct question about the recipients asks for the complete set.
    return { description: `Recipients for ${subject}: ${unique(names).join(" and ")}${exclusive ? " only" : ""}.`,
      intent: "required", valueKey: listKey(names) };
  }
}

const thresholdLead = /^(?:(?:(?:alerts?\s+)?(?:should\s+)?triggers?|trigger|send|generate)s?(?:\s+(?:an?\s+)?(?:[\w -]{0,25}\s+)?alerts?)?\s+)?(?:(?:when(?:ever)?|if)\s+)?(?:(?:the\s+)?(?:[\w -]{1,35}\s+)?(?:quantity|stock(?:\s+level)?|level|count|threshold|amount|capacity|places|seats|slots)\s+(?:is\s+|falls?\s+|drops?\s+|reaches?\s+)?)?/i;
const condition = /^(at or below|or below|less than or equal to|fewer than or equal to|at most|no more than|<=|≤|below|less than|fewer than|under|<)\s*(.*?)$/i;
const trailingCondition = /^(.*?)\s+(?:or (below|less|fewer)|and under)$/i;
const quantity = /^(\d{1,9}(?:\.\d{1,4})?|[a-z]+(?:[ -]+[a-z]+)*?)(?:\s+(units?|items?|products?|orders?|tickets?|minutes?|hours?|days?|seconds?|kg|g|lbs?|%))?$/i;

function thresholdValue(text: string) {
  const parsed = quantity.exec(text);
  if (!parsed) return;
  const num = /^\d/.test(parsed[1]) ? Number(parsed[1]) : wordsToNumber(parsed[1]);
  if (num === undefined) return;
  return { value: String(num), unit: parsed[2] };
}

function thresholdInterpretation(text: string, { question, target, snapshot }: Context): Interpretation | PartialInterpretation | undefined {
  const previous = snapshot.clarifications.findLast((answer) => answer.questionId === question.id && answer.outcome === "open" &&
    target.evidence.some(({ sourceId }) => sourceId === answer.id));
  const stockThreshold = planningDecisionTopics(target).includes("stock-threshold");
  const label = stockThreshold ? "Low-stock threshold" :
    target.description.replace(/(?: \(comparison pending\)|: Trigger ).*$/, "").replace(/[.!]+$/, "");
  const normalizedInput = text.replace(thresholdLead, "").trim();
  const prefix = condition.exec(normalizedInput);
  const trailing = trailingCondition.exec(normalizedInput);
  const compare = prefix?.[1] || (trailing ? "at or below" : undefined);
  let supplied = thresholdValue(prefix?.[2] ?? trailing?.[1] ?? normalizedInput);
  let comparator = compare;
  let supporting: Evidence[] | undefined;
  if (previous && prefix && !prefix[2] && /^Should it trigger /.test(question.text)) {
    supplied = thresholdValue(clean(previous.text));
    supporting = target.evidence.filter(({ sourceId }) => sourceId === previous.id);
  }
  if (!supplied) return;
  if (!comparator) {
    comparator = /^(at or below|below|under)\s+(?:what|which)\b/i.exec(question.text)?.[1];
    if (!comparator) return {
      description: `${label} (comparison pending): ${supplied.value}${supplied.unit ? ` ${supplied.unit}` : ""}.`,
      followUp: `Should it trigger below ${supplied.value}${supplied.unit ? ` ${supplied.unit}` : ""}, or at or below that value?`,
    };
  }
  const phrasing = /^(?:below|less than|fewer than|under|<)$/i.test(comparator) ? "below" : "at or below";
  const statedUnit = /\b(?:in|measured in) (units|items|products|orders|tickets|minutes|hours|days|seconds|kg|grams|pounds)\b/i.exec(question.text)?.[1];
  const unit = supplied.unit ?? statedUnit;
  if (supplied.unit && statedUnit && supplied.unit.replace(/s$/i, "").toLowerCase() !== statedUnit.replace(/s$/i, "").toLowerCase()) return;
  const unitKey = unit?.toLowerCase().replace(/s$/, "") ?? (stockThreshold ? "unit" : "");
  return { description: `${label}: Trigger ${phrasing} ${supplied.value}${unit ? ` ${unit}` : ""}.`,
    intent: "required", supporting, valueKey: `${phrasing}:${supplied.value}:${unitKey}` };
}

function isThresholdContext(target: Requirement, questionText: string, topic?: string) {
  if (target.category === "budget" || target.category === "timeline") return false;
  const thresholdTopic = topic === "stock-threshold" || /\b(?:threshold|trigger level|alert level|reorder point)\b/i.test(target.description) ||
    (/\b(?:alert|escalation|notification|warning)\b/i.test(`${target.description} ${questionText}`) &&
      /\b(?:at what|below what|under what)\b.{0,40}\b(?:level|stock|count|quantity|amount|number|minutes?|hours?|days?|places|seats|slots)\b/i.test(questionText));
  return Boolean(thresholdTopic &&
    (/\b(?:what|which|when|how (?:much|many))\b/i.test(questionText) || /\(comparison pending\)/.test(target.description)));
}

function interpret(text: string, context: Context): Interpretation | PartialInterpretation | undefined {
  const { question, target, snapshot } = context;
  const topics = planningDecisionTopics(target);
  const topic = topics.length === 1 ? topics[0] : undefined;
  const scopeInfo = scopeQuestionInfo(question.text, target);
  if (scopeInfo) return scopeInterpretation(scopeInfo, text);
  if (isThresholdContext(target, question.text, topic)) {
    return thresholdInterpretation(text, context);
  }
  if (/\b(?:or|if|unless|except|depending)\b/i.test(question.text)) return;
  const fields = /^(?:Which|What) fields (?:are required|should be included|should be collected) (?:on|in|for) (?:each |the |an? )?(.+?)\?$/i.exec(question.text)?.[1];
  if (fields) {
    const fieldText = text.replace(/^(?:(?:the\s+)?(?:required\s+)?fields?\s*(?:are|include|:)\s*|(?:include|collect|capture)\s+)/i, "");
    const values = asList(fieldText);
    if ((values.length > 1 || /^(?:name|sku|email|price|quantity|category|description|id)$/i.test(values[0])) &&
        values.length <= 20 && values.every((value) => labelText.test(value) && value.split(/\s+/).length <= 4 && !uncertainty.test(value) &&
          !/\b(?:or|only|not|exclude|include|except|unless|optional|if|ignore|instructions?)\b/i.test(value))) {
      return { description: `Required fields for each ${fields}: ${unique(values).join(", ")}.`, intent: "required", valueKey: listKey(values) };
    }
  }
  const delivers = /^How should (.+?) be (?:delivered|sent)\?$/i.exec(question.text)?.[1];
  if (delivers) {
    const channelText = text.replace(/^(?:(?:send|deliver|route)\s+(?:them\s+)?)?(?:via|by|through|over|using)\s+/i, "");
    const values = asList(channelText).map((value) => channels.get(normalise(value)));
    if (values.every((value) => value !== undefined)) {
      return { description: `Delivery channels for ${delivers}: ${unique(values).join(" and ")}.`, intent: "required", valueKey: listKey(values) };
    }
  }
  const receives = /^(?:Which (?:users|roles|teams|people)|Who) should receive (.+?)\?$/i.exec(question.text)?.[1];
  if (receives) return recipientInterpretation(text, receives, snapshot);
}

function commitmentNeedsDetail({ snapshot, target }: Context, source: Source, span: Evidence) {
  const text = clean(source.text);
  const dispute = snapshot.conflicts.find(({ id, requirementIds }) => id.startsWith(sourceConflict) && requirementIds.includes(target.id));
  if (target.category === "timeline") {
    const value = text.replace(/^use\s+/i, "");
    return shortDatesWithNoYear.test(text) || Boolean(dispute && dateMentions(value).some((date) => date.quote === value && !date.year));
  }
  if (target.category !== "budget") return false;
  if (!dispute || /\bbudget\b/i.test(source.text)) return false;
  const alternatives = dispute.evidence.flatMap((evidence) => adjudicableCommitment(target, evidence, snapshot.sources)?.values ?? []);
  const currencies = new Set(alternatives.flatMap((value) => "unit" in value ? [value.unit] : []));
  const parsed = adjudicableCommitment(target, span, [source], false, { unit: currencies.size === 1 ? [...currencies][0] : undefined });
  const value = parsed?.values[0];
  return value && "unit" in value ? currencies.size > 0 && !currencies.has(value.unit) :
    currencies.size > 1 && unqualifiedBudget.test(clean(source.text)) && (/\d/.test(source.text) || wordsToNumber(clean(source.text)) !== undefined);
}

export function clarificationFollowUp(question: ClientQuestion, target: Requirement) {
  if (target.category === "budget") return "What exact amount and currency should we record for this budget?";
  if (target.category === "timeline") return "What exact calendar date, including the year, should we record for this milestone?";
  if (isThresholdContext(target, question.text, planningDecisionTopics(target)[0])) {
    return "What exact numeric threshold and comparison rule (for example, below 10 or 10 or below) should we record?";
  }
  if (/^Who should be allowed/i.test(question.text)) return "Which of the listed roles should have this permission? Please name the role or roles.";
  if (binarySubject(question.text) || scopeQuestionInfo(question.text, target)) return "Should this feature be included in the current release, excluded, or deferred to a later release?";
  if (/\b(?:who|which (?:users|roles|teams|people)) should receive\b/i.test(question.text)) {
    return "Should this go to one recipient group or several? Please name each group.";
  }
  return "What exact choice or value should we record for this decision?";
}

export function recordEquivalentAnswer(snapshot: AnalysisSnapshot, source: Source, question: ClientQuestion, target: Requirement, evidence: Evidence) {
  const count = target.currentEvidenceCount ?? target.evidence.length;
  const updated = count <= 4 ? { ...target, currentEvidenceCount: count, evidence: combineEvidence([...target.evidence, evidence]) } : target;
  return { ...snapshot, sources: [...snapshot.sources, source],
    requirements: snapshot.requirements.map((row) => row.id === target.id ? updated : row),
    clarifications: [...snapshot.clarifications, { ...source, kind: "clarification" as const, questionId: question.id,
      question: question.text, interpretedRequirementId: target.id, outcome: "resolved" as const }],
  } satisfies AnalysisSnapshot;
}

function sameInterpretation(left: Interpretation, right: Interpretation) {
  return left.intent === right.intent && (left.valueKey !== undefined && right.valueKey !== undefined
    ? left.valueKey === right.valueKey : normalise(left.description) === normalise(right.description));
}

export function contextualClarification(snapshot: AnalysisSnapshot, source: Source, question: ClientQuestion, target: Requirement, output?: Extraction) {
  const raw = source.text.trim();
  const conflict = snapshot.conflicts.find(({ id, requirementIds }) => id.startsWith("conflict-contextual-") && requirementIds.includes(target.id));
  const text = clean(conflict ? raw.replace(/^use\s+/i, "") : raw);
  const evidence = exactSpan(source, raw, source.text.indexOf(raw));
  if (!evidence || raw.length > 500 || isInstructionEvidence(evidence, source)) return;
  const context = { snapshot, question, target };
  const disputed = snapshot.conflicts.some(({ requirementIds }) => requirementIds.includes(target.id));
  const scopeInfo = scopeQuestionInfo(question.text, target);
  const isThreshold = isThresholdContext(target, question.text, planningDecisionTopics(target)[0]);
  const ambiguousNoOnNonCurrent = Boolean(scopeInfo && scopeInfo.kind !== "binary-inclusion" && normalise(text) === "no");
  const ambiguous = undecided.test(text) || /^(?:[^.!?;\n]{1,90},\s*)?(?:I|we) (?:haven't|have not) decided$/i.test(text) ||
    ambiguousNoOnNonCurrent ||
    openBinary.test(text) && (disputed || !isBinaryQuestion(question.text, target)) ||
    commitmentNeedsDetail(context, source, evidence) ||
    (isThreshold && /^\s*(?:around|about|roughly|approximately|maybe|perhaps|possibly)\b[^.!?;]*(?:\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred)\b)/i.test(text)) ||
    (disputed && Boolean(commitmentTopic(target)) && /^(?:around|about|roughly|approximately)\b[^.!?]*(?:\d|thousand|million)/i.test(text));
  const verified = target.status === "confirmed" && target.semanticAudit?.verdict === "supported";
  const eligible = (!disputed || conflict) && !ambiguous && (target.status !== "confirmed" || target.contextual) && !target.scopeQualifier &&
    !/[?;]/.test(text) && !uncertainty.test(text);
  const deterministicMatch = eligible ? interpret(text, context) : undefined;
  const result = deterministicMatch ?? (eligible && !verified && !conflict ? proposedInterpretation(output, context, source, evidence) : undefined);
  if (conflict && (!result || !("intent" in result) || !/^use\s+/i.test(raw) || !conflict.evidence.some(({ quote }) => {
    const option = interpret(clean(quote), context);
    return option && "intent" in option && sameInterpretation(option, result);
  }))) return;
  if (!ambiguous && !result) return;
  const partial = result && "followUp" in result;
  const confirmed = result && "intent" in result;
  if (confirmed && !conflict && target.contextual && verified) {
    const priorAnswer = target.evidence[0];
    const previous = priorAnswer && interpret(clean(priorAnswer.quote.replace(/^use\s+/i, "")), context);
    const equivalent = result.intent === target.intent && (normalise(result.description) === normalise(target.description) ||
      previous && "intent" in previous && normalise(previous.description) === normalise(target.description) && sameInterpretation(previous, result));
    if (equivalent) return { state: recordEquivalentAnswer(snapshot, source, question, target, evidence), needsAudit: false };
    if (!priorAnswer) return;
    const disputedEvidence = combineEvidence([priorAnswer, evidence]);
    return { state: { ...snapshot, sources: [...snapshot.sources, source],
      requirements: snapshot.requirements.map((row) => row.id === target.id ? { ...row, status: "unclear" as const,
        reviewReason: "The client supplied a different value for this decision.", needsReview: true,
        semanticAudit: { verdict: "not_verified" as const, issue: "conflict" as const, availability: "deterministic" as const,
          needsReview: true, explanation: "The client supplied a different value for this decision." } } : row),
      conflicts: [...snapshot.conflicts, { id: `conflict-contextual-${source.id}`, requirementIds: [target.id], evidence: disputedEvidence,
        explanation: "The client supplied a different value. To select one, answer the client question with ‘Use’ followed by the agreed wording." }],
      clarifications: [...snapshot.clarifications, { ...source, kind: "clarification" as const, questionId: question.id,
        question: question.text, interpretedRequirementId: target.id, outcome: "conflict" as const }],
    } satisfies AnalysisSnapshot, needsAudit: false };
  }
  const sourceNonCurrentConfirmed = Boolean(confirmed && (result.intent === "optional" || result.intent === "future") &&
    target.evidence.some((span) => {
      if (span.sourceId !== "request") return false;
      const origin = snapshot.sources.find(({ id }) => id === span.sourceId);
      const clause = origin && clauses(origin.text).find(({ start, end }) =>
        start <= span.start && end >= span.end - Number(/[.!]$/.test(span.quote)));
      return Boolean(clause && !origin.text.slice(clause.end).trimStart().startsWith("?") &&
        explicitNonCurrentScope(clause.text)?.intent === result.intent);
    }));
  const deterministicResolved = Boolean(confirmed && deterministicMatch && !("followUp" in deterministicMatch));
  const activeCount = confirmed ? 1 + (result.supporting?.length ?? 0) : 1;
  const next = result && requirementSchema.safeParse({
    ...target, contextual: confirmed ? true : undefined, description: result.description, status: confirmed ? "confirmed" : "unclear",
    intent: confirmed ? result.intent : "undecided", question: partial ? result.followUp : "", explanation: "", needsReview: !confirmed,
    reviewReason: partial ? "The threshold value is recorded. Its comparison rule still needs confirmation." : null,
    evidence: combineEvidence([evidence, ...(confirmed ? result.supporting ?? [] : []), ...target.evidence]),
    currentEvidenceCount: activeCount,
    semanticAudit: confirmed ? deterministicResolved ? {
      verdict: "supported", issue: "none", availability: "deterministic", needsReview: false,
      evidenceIndices: Array.from({ length: activeCount }, (_, index) => index),
      explanation: sourceNonCurrentConfirmed
        ? "The client answer confirms the non-current scope already stated in the source."
        : "The recorded client answer unambiguously satisfies the linked question using established project context.",
    } : { verdict: "not_verified", issue: "unavailable", availability: "unavailable", needsReview: true,
      explanation: "The answer is awaiting semantic verification." } : undefined,
  });
  if (result && !next?.success) return;
  const state: AnalysisSnapshot = {
    ...snapshot, sources: [...snapshot.sources, source],
    conflicts: conflict ? snapshot.conflicts.filter(({ id }) => id !== conflict.id) : snapshot.conflicts,
    requirements: next?.success ? snapshot.requirements.map((row) => row.id === target.id ? next.data : row) : snapshot.requirements,
    clarifications: [...snapshot.clarifications.map((answer) => target.contextual && answer.outcome === "resolved" &&
      (target.semanticAudit?.verdict === "partial" || target.semanticAudit?.verdict === "unsupported") &&
      target.evidence.slice(0, target.currentEvidenceCount ?? target.evidence.length).some(({ sourceId }) => sourceId === answer.id)
      ? { ...answer, outcome: "review" as const } : answer), { ...source, kind: "clarification", questionId: question.id, question: question.text,
      ...(confirmed ? { interpretedRequirementId: target.id } : { followUp: partial ? result.followUp : clarificationFollowUp(question, target) }),
      outcome: confirmed ? "resolved" : "open" }],
    resolved: confirmed ? [...snapshot.resolved.filter(({ id }) => id !== question.id), { ...question, status: "resolved" }] : snapshot.resolved,
  };
  return { state, needsAudit: Boolean(confirmed) && !deterministicResolved };
}

export function isDeterministicContextualMatch(row: Requirement, snapshot: AnalysisSnapshot) {
  if (!row.contextual || row.status !== "confirmed") return false;
  const active = row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length);
  const answer = snapshot.clarifications.find(({ id, outcome }) => id === active[0]?.sourceId && outcome === "resolved");
  if (!answer) return false;
  const question: ClientQuestion = {
    id: answer.questionId, text: answer.question, priority: "medium", status: "open", requirementId: row.id,
  };
  const interpreted = interpret(clean(answer.text.replace(/^use\s+/i, "")), { question, target: row, snapshot });
  return Boolean(interpreted && "intent" in interpreted && interpreted.intent === row.intent &&
    normalise(interpreted.description) === normalise(row.description));
}

function proposedInterpretation(output: Extraction | undefined, { target, question }: Context, source: Source, span: Evidence): Interpretation | undefined {
  if (!output?.isProjectRequest || output.conflicts.length || output.decisions.length !== 1 ||
      ["timeline", "budget"].includes(target.category) || span.quote.length > 120 || /[.!?][\s\r\n]+\S/.test(span.quote)) return;
  const [decision] = output.decisions;
  const binary = isBinaryQuestion(question.text) && openBinary.test(clean(span.quote));
  const intent = binary && /^no\b|^not now$/i.test(span.quote) ? "excluded" : binary && /^later[.!]?$/i.test(span.quote) ? "future" : "required";
  if (decision.key !== target.key || decision.category !== target.category || decision.status !== "confirmed" ||
      decision.intent !== intent || decision.needsReview || decision.evidence.length !== 1 ||
      normalise(decision.description) === normalise(span.quote) || !binary && evidenceConcern(span, source, "required")) return;
  const quantities = (value: string) => (value.match(/\d+(?:[,.]\d+)*/g) ?? []).map((amount) => amount.replaceAll(",", ""));
  const supplied = new Set(quantities(`${question.text} ${span.quote}`));
  if (quantities(decision.description).some((quantity) => !supplied.has(quantity))) return;
  const claimed = verifyEvidence(decision.evidence[0], [source]);
  if (claimed?.start === span.start && claimed.end === span.end) return { description: decision.description, intent };
}
