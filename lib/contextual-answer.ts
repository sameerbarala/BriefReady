import type { AnalysisSnapshot } from "./analysis";
import { adjudicableCommitment, commitmentTopic, sourceConflict } from "./commitments";
import { clauses, evidenceConcern, exactSpan, isInstructionEvidence } from "./coverage";
import { combineEvidence, dateMentions, normalise } from "./decisions";
import { verifyEvidence } from "./evidence";
import { requirementSchema, type ClientQuestion, type Evidence, type Extraction, type Requirement, type Source } from "./models";
import { wordsToNumber } from "./number-words";
import { role } from "./permission-coverage";
import { planningDecisionTopics } from "./planning-coverage";

type Interpretation = { description: string; intent: "required" | "excluded" | "future"; supporting?: Evidence[] };
type PartialInterpretation = { description: string; followUp: string };
type Context = { question: ClientQuestion; target: Requirement; snapshot: AnalysisSnapshot };

const undecided = /^(?:maybe|not sure|i(?:'m| am) not sure|we(?:'re| are) not sure|whatever (?:is best|you think)|unsure|tbd|to be (?:decided|determined))$/i;
const openBinary = /^(?:yes|no|yes,? include it|no,? exclude it|not now|later)$/i;
const uncertainty = /\b(?:maybe|not sure|haven't decided|have not decided|either|perhaps|tbd|to be decided|whatever is best|around|roughly|possibly|approximately)\b/i;
const shortDatesWithNoYear = /^(?:use )?(?:soon|asap|next month|next year|\d{1,2}[/.\-]\d{1,2}(?:[/.\-]\d{2,4})?)$/i;
const unqualifiedBudget = /^(?:use )?(?:\d[\d,.]*(?:\s*k)?|[a-z -]+)$/i;
const answerList = /\s*(?:,\s*(?:and\s+)?|\s+and\s+|\r?\n\s*(?:[-*•]\s+|\d+[.)]\s+)?)\s*/i;
const labelText = /^[\p{L}\p{N}][\p{L}\p{N} _/-]{0,48}$/u;
const unique = (values: string[]) => values.filter((value, index) =>
  values.findIndex((other) => normalise(value) === normalise(other)) === index);
const clean = (text: string) => text.trim().replace(/[.!]+$/, "");
const asList = (text: string) => text.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, "").split(answerList).map(clean);
const channels = new Map(Object.entries({
  email: "Email", "e mail": "Email", sms: "SMS", "text message": "SMS", "text messages": "SMS",
  whatsapp: "WhatsApp", "whats app": "WhatsApp", push: "Push notifications", "push notification": "Push notifications",
  "push notifications": "Push notifications", "in app": "In-app notifications", "in app notification": "In-app notifications",
  "in app notifications": "In-app notifications", slack: "Slack", "microsoft teams": "Microsoft Teams",
}));

function binarySubject(question: string) {
  const match = /^(?:Should (.+?) be included|Should (?:we|the (?:project|app|site|system|portal)) include (.+?)|Do you (?:need|want) (.+?)) in (?:the )?current (?:release|scope)\?$/i.exec(question);
  const subject = match?.slice(1).find(Boolean);
  if (subject && /^[\p{L}\p{N}][\p{L}\p{N} /&-]{0,130}$/u.test(subject) &&
      !/\b(?:or|and|not|except|unless|if|also|instead|both|only)\b/i.test(subject)) return subject;
}

function isBinaryQuestion(question: string) {
  return /^(?:am|is|are|do|does|should|will|can|must|would|has|have|may)\b[^?!;]+\?$/i.test(question) &&
    !/\b(?:and|or|unless|except|if|whether|which)\b/i.test(question);
}

function binaryInterpretation(subject: string, text: string): Interpretation | undefined {
  // Full commands must name the same subject and explicitly distinguish scope.
  const simple = normalise(text);
  const name = normalise(subject);
  if (["yes", "yes include it", `include ${name}`, `yes include ${name}`, `include ${name} in the current release`].includes(simple)) {
    return { description: `Include ${subject} in the current release.`, intent: "required" };
  }
  if (["no", "no exclude it", "not now", `exclude ${name}`, `no exclude ${name}`, `do not include ${name}`].includes(simple)) {
    return { description: `Exclude ${subject} from the current release.`, intent: "excluded" };
  }
  if (["later", `defer ${name}`, `defer ${name} to a future release`].includes(simple)) {
    return { description: `Defer ${subject} to future scope.`, intent: "future" };
  }
}

function roleKey(text: string) {
  return role(text).replace(/(?:ies|([^s])s)$/g, (_match, previous: string | undefined) => previous ? previous : "y");
}

function declaredRoles(snapshot: AnalysisSnapshot) {
  const verified = snapshot.requirements.filter(({ semanticAudit, status }) => status === "confirmed" && semanticAudit?.verdict === "supported")
    .flatMap((row) => row.evidence.slice(0, row.currentEvidenceCount ?? row.evidence.length));
  const groups = snapshot.sources.flatMap((source) => clauses(source.text).flatMap(({ text, start }) => {
    const names = /\broles\s*(?::|are\s+|include\s+)(.+)$/i.exec(text)?.[1];
    const evidence = names && exactSpan(source, text, start);
    if (!names || !evidence || evidenceConcern(evidence, source, "required") || isInstructionEvidence(evidence, source) ||
        (source.kind !== "request" && !verified.some((span) => span.sourceId === evidence.sourceId && span.start <= start && span.end >= evidence.end))) return [];
    return [asList(names)];
  })).filter((names) => names.length >= 2 && names.length <= 12 && names.every((name) => labelText.test(name) && !uncertainty.test(name)));
  // Scope words such as "both" require a single established role set.
  if (groups.length === 1) return groups[0];
  return [];
}

function recipientInterpretation(text: string, subject: string, snapshot: AnalysisSnapshot): Interpretation | undefined {
  const named = text.replace(/\s+only$/i, "").replace(/^only\s+/i, "");
  const exclusive = named !== text;
  const roles = declaredRoles(snapshot);
  if (/^(?:all users|everyone|both(?: roles)?)$/i.test(named)) {
    if (!exclusive && roles.length && (!/^both/i.test(named) || roles.length === 2)) {
      return { description: `Recipients for ${subject}: ${/^both/i.test(named) ? "both roles" : "all users"} (${roles.join(" and ")}).`, intent: "required" };
    }
    return;
  }
  const names = asList(named).map((value) => {
    const matches = roles.filter((known) => roleKey(known) === roleKey(value));
    return matches.length === 1 ? matches[0] : undefined;
  });
  if (names.length && names.every((name) => name !== undefined)) {
    return { description: `Recipients for ${subject}: ${unique(names).join(" and ")}${exclusive ? " only" : ""}.`, intent: "required" };
  }
}

const condition = /^(?:when\s+)?(?:(?:(?:the )?(?:quantity|stock(?: level)?|[\w -]{1,35} count))\s+(?:is\s+|falls?\s+|drops?\s+)?)?(at or below|or below|less than or equal to|at most|no more than|<=|≤|below|less than|under|<)\s*(.*?)$/i;
const trailingCondition = /^(.*?)\s+(?:or (below|less)|and under)$/i;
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
  const label = planningDecisionTopics(target).includes("stock-threshold") ? "Low-stock threshold" :
    target.description.replace(/ \(comparison pending\).*$/, "").replace(/[.!]+$/, "");
  const prefix = condition.exec(text);
  const trailing = trailingCondition.exec(text);
  const compare = prefix?.[1] || (trailing ? "at or below" : undefined);
  let supplied = thresholdValue(prefix?.[2] ?? trailing?.[1] ?? text);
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
  const phrasing = /^(?:below|less than|under|<)$/i.test(comparator) ? "below" : "at or below";
  const statedUnit = /\b(?:in|measured in) (units|items|products|orders|tickets|minutes|hours|days|seconds|kg|grams|pounds)\b/i.exec(question.text)?.[1];
  const unit = supplied.unit ?? statedUnit;
  if (supplied.unit && statedUnit && supplied.unit.replace(/s$/i, "").toLowerCase() !== statedUnit.replace(/s$/i, "").toLowerCase()) return;
  return { description: `${label}: Trigger ${phrasing} ${supplied.value}${unit ? ` ${unit}` : ""}.`, intent: "required", supporting };
}

function interpret(text: string, context: Context): Interpretation | PartialInterpretation | undefined {
  const { question, target, snapshot } = context;
  const topics = planningDecisionTopics(target);
  const topic = topics.length === 1 ? topics[0] : undefined;
  const subject = binarySubject(question.text);
  if (subject) return binaryInterpretation(subject, text);
  if ((topic === "stock-threshold" || /\bthreshold\b/i.test(target.description)) &&
      (/\b(?:what|which|when|how (?:much|many))\b/i.test(question.text) || /\(comparison pending\)/.test(target.description))) {
    return thresholdInterpretation(text, context);
  }
  if (/\b(?:or|if|unless|except|depending)\b/i.test(question.text)) return;
  const fields = /^Which fields (?:are required|should be included) (?:on|in|for) (?:each |the |an? )?(.+?)\?$/i.exec(question.text)?.[1];
  if (fields) {
    const values = asList(text);
    if ((values.length > 1 || /^(?:name|sku|email|price|quantity|category|description|id)$/i.test(values[0])) &&
        values.length <= 20 && values.every((value) => labelText.test(value) && !uncertainty.test(value) &&
          !/\b(?:or|only|not|exclude|include|except|unless|optional|if|ignore|instructions?)\b/i.test(value))) {
      return { description: `Required fields for each ${fields}: ${unique(values).join(", ")}.`, intent: "required" };
    }
  }
  const delivers = /^How should (.+?) be (?:delivered|sent)\?$/i.exec(question.text)?.[1];
  if (delivers) {
    const values = asList(text).map((value) => channels.get(normalise(value)));
    if (values.every((value) => value !== undefined)) {
      return { description: `Delivery channels for ${delivers}: ${unique(values).join(" and ")}.`, intent: "required" };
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
  if (/^Who should be allowed/i.test(question.text)) return "Which of the listed roles should have this permission? Please name the role or roles.";
  if (binarySubject(question.text)) return "Should this feature be included in the current release, excluded, or deferred to a later release?";
  if (/\b(?:who|which (?:users|roles|teams|people)) should receive\b/i.test(question.text)) {
    return "Should this go to one recipient group or several? Please name each group.";
  }
  return "What exact choice or value should we record for this decision?";
}

export function contextualClarification(snapshot: AnalysisSnapshot, source: Source, question: ClientQuestion, target: Requirement, output?: Extraction) {
  const raw = source.text.trim();
  const text = clean(raw);
  const evidence = exactSpan(source, raw, source.text.indexOf(raw));
  if (!evidence || raw.length > 500 || isInstructionEvidence(evidence, source)) return;
  const context = { snapshot, question, target };
  const disputed = snapshot.conflicts.some(({ requirementIds }) => requirementIds.includes(target.id));
  const ambiguous = undecided.test(text) || /^(?:[^.!?;\n]{1,90},\s*)?(?:I|we) (?:haven't|have not) decided$/i.test(text) ||
    openBinary.test(text) && (disputed || !isBinaryQuestion(question.text)) ||
    commitmentNeedsDetail(context, source, evidence) ||
    (disputed && Boolean(commitmentTopic(target)) && /^(?:around|about|roughly|approximately)\b[^.!?]*(?:\d|thousand|million)/i.test(text));
  const result = !disputed && !ambiguous && target.status !== "confirmed" && !target.scopeQualifier &&
    !/[?;:]/.test(text) && !uncertainty.test(text) ? (interpret(text, context) ?? proposedInterpretation(output, context, source, evidence)) : undefined;
  if (!ambiguous && !result) return;
  const partial = result && "followUp" in result;
  const confirmed = result && "intent" in result;
  const next = result && requirementSchema.safeParse({
    ...target, contextual: confirmed ? true : undefined, description: result.description, status: confirmed ? "confirmed" : "unclear",
    intent: confirmed ? result.intent : "undecided", question: partial ? result.followUp : "", explanation: "", needsReview: !confirmed,
    reviewReason: partial ? "The threshold value is recorded. Its comparison rule still needs confirmation." : null,
    evidence: combineEvidence([evidence, ...(confirmed ? result.supporting ?? [] : []), ...target.evidence]),
    currentEvidenceCount: confirmed ? 1 + (result.supporting?.length ?? 0) : 1,
    semanticAudit: confirmed ? { verdict: "not_verified", issue: "unavailable", availability: "unavailable", needsReview: true,
      explanation: "The answer is awaiting semantic verification." } : undefined,
  });
  if (result && !next?.success) return;
  const state: AnalysisSnapshot = {
    ...snapshot, sources: [...snapshot.sources, source],
    requirements: next?.success ? snapshot.requirements.map((row) => row.id === target.id ? next.data : row) : snapshot.requirements,
    clarifications: [...snapshot.clarifications, { ...source, kind: "clarification", questionId: question.id, question: question.text,
      ...(confirmed ? { interpretedRequirementId: target.id } : { followUp: partial ? result.followUp : clarificationFollowUp(question, target) }),
      outcome: confirmed ? "resolved" : "open" }],
    resolved: confirmed ? [...snapshot.resolved.filter(({ id }) => id !== question.id), { ...question, status: "resolved" }] : snapshot.resolved,
  };
  return { state, needsAudit: Boolean(confirmed) };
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
