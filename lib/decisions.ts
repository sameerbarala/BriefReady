import type { Evidence, Requirement } from "./models";

export const normalise = (text: string) =>
  text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";

const milestones = [
  { id: "design-approval", title: "Design approval date", pattern: /\b(?:design|mockups?|wireframes?)\b.{0,32}\b(?:approv\w*|sign off|signoff)\b|\b(?:approv\w*|sign off)\b.{0,32}\b(?:design|mockups?|wireframes?)\b/ },
  { id: "testing", title: "Testing deadline", pattern: /\b(?:testing|qa|quality assurance|user acceptance tests?) (?:must |should |will |is )?(?:be )?(?:finish\w*|complet\w*|done|due|deadline|end\w*|sign off)\b|\b(?:complet\w*|finish\w*) (?:the )?(?:testing|qa)\b/ },
  { id: "development-completion", title: "Development completion date", pattern: /\b(?:development|implementation|coding|build) (?:finish\w*|complet\w*|deadline|end date)\b|\b(?:complet\w*|finish\w*) (?:the )?(?:development|implementation|coding)\b|\b(?:development|implementation|coding) (?:be |is |must be )?(?:finish\w*|complet\w*|done|end\w*)\b/ },
  { id: "launch", title: "Launch deadline", pattern: /\b(?:launch\w*|go live|release date|publish date|public release|rollout)\b/ },
  { id: "delivery", title: "Delivery date", pattern: /\b(?:deliver(?:y|ed|ing)?|hand ?off|hand over|handover|complet\w*|finish\w*|deadline|asap|as soon as possible|as quickly as possible|urgently)\b/ },
];

export function timelineTopic(text: string) {
  const subject = normalise(text);
  const matches = milestones.filter(({ pattern }) => pattern.test(subject));
  const specific = matches.filter(({ id }) => id !== "delivery");
  // A single stage can be described as a completion or delivery. Multiple
  // named stages in one phrase are too broad to assign automatically.
  const match = specific.length ? specific.length === 1 ? specific[0] : null : matches[0];
  if (!match) return null;
  const scope = subject.match(/\b(?:phase \w+|stage \w+|beta|pilot|mvp|first draft|second draft)\b/)?.[0];
  return { id: scope ? match.id + ":" + scope : match.id, title: scope ? null : match.title };
}

export function decisionTopic(row: Pick<Requirement, "category" | "description" | "question" | "evidence">) {
  if (row.category !== "timeline") return null;
  return timelineTopic(row.description + " " + row.question) ??
    timelineTopic(row.evidence.map(({ quote }) => quote).join(" "));
}

const dateMonth = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const calendarDates = new RegExp(
  "\\b(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)?[ -]+" + dateMonth + "(?:[ ,]+\\d{4})?|" +
  dateMonth + "[ -]+\\d{1,2}(?:st|nd|rd|th)?(?:[ ,]+\\d{4})?)\\b", "gi",
);
const monthNames = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

export function dateMentions(text: string) {
  return [...text.matchAll(calendarDates)].flatMap(({ 0: quote, index }) => {
    const [first, second, third] = normalise(quote).split(" ");
    const monthFirst = /^[a-z]/.test(first);
    const date = {
      quote, index,
      year: Number(first.length === 4 && !monthFirst ? first : third) || null,
      month: first.length === 4 && !monthFirst ? Number(second) :
        monthNames.indexOf((monthFirst ? first : second).slice(0, 3)) + 1,
      day: parseInt(first.length === 4 && !monthFirst ? third : monthFirst ? second : first, 10),
    };
    const days = new Date(Date.UTC(date.year ?? 2000, date.month, 0)).getUTCDate();
    return date.month >= 1 && date.month <= 12 && date.day >= 1 && date.day <= days ? [date] : [];
  });
}

export function datesDisagree(a: ReturnType<typeof dateMentions>[number], b: ReturnType<typeof dateMentions>[number]) {
  return a.month !== b.month || a.day !== b.day || Boolean(a.year && b.year && a.year !== b.year);
}

export function combineEvidence(rows: Evidence[]) {
  return rows.filter((span, index) => rows.findIndex(({ sourceId, start, end }) =>
    sourceId === span.sourceId && start === span.start && end === span.end) === index);
}

function sentenceCase(text: string) {
  return text.replace(/^[a-z](?=[a-z]|\s)/, (letter) => letter.toUpperCase());
}

export function deliverableLabel(description: string) {
  const fragment = description.match(/^(?:with|and)\s+(?:an?\s+)?(.+)$|^an?\s+(\S+\s+.+)$/i);
  if (!fragment) return description;
  const subject = fragment[1] ?? fragment[2];
  return /^(?:build|add|include|implement|do not|ensure|provide|support|create|design|deliver)\b/i.test(subject)
    ? sentenceCase(subject) : `Implement ${subject}`;
}

export function plainDescription(row: Requirement) {
  const subject = normalise(row.description);
  if (row.status !== "confirmed" && row.category === "responsibilities" &&
      /^(?:ownership of deferred project inputs|remaining project inputs responsibilities)$/.test(subject)) {
    return "Remaining content responsibilities";
  }
  if (row.status !== "confirmed") {
    const topic = decisionTopic(row);
    if (topic?.title) return topic.title;
  }
  const title = row.description.replace(/^(?:ease-of-use expectations|acceptance criteria|remaining content responsibilities)$/i,
    (label) => label.toLowerCase());
  return sentenceCase(row.intent === "required" && /^(?:with|and)\s/i.test(title) ? deliverableLabel(title) : title);
}
