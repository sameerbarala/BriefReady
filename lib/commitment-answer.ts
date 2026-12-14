import { evidenceConcern, exactSpan, isInstructionEvidence } from "./coverage";
import { dateMentions, datesDisagree, timelineTopic } from "./decisions";
import type { Evidence, Source } from "./models";
import { wordsToNumber } from "./number-words";

export type AnswerTopic = { id: string; category: "budget" | "timeline" };
type CalendarDate = ReturnType<typeof dateMentions>[number];
type Money = { unit: string; cents: bigint };
type Value = Money | CalendarDate;
export type CommitmentAnswer = { evidence: Evidence; values: Value[]; display?: string };

const units: Record<string, string> = { "₹": "INR", RS: "INR", "$": "USD", "€": "EUR", "£": "GBP" };
const symbols: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£" };
const currencyCodes = new Set(Intl.supportedValuesOf("currency"));
export const currencyToken = "[₹$€£]|[A-Z]{3}(?![A-Za-z])|Rs\\.?";
const unit = currencyToken;
const moneyPattern = new RegExp(`^(?:(${unit})\\s*)?(\\d{1,12}(?:,\\d{2,3})*(?:\\.\\d{1,2})?)(?:\\s*(k))?(?:\\s*(${unit}))?$`, "i");
export function currencyCode(value: string) {
  const code = value.toUpperCase().replace(/\.$/, "");
  return units[code] ?? (currencyCodes.has(code) ? code : undefined);
}

function money(text: string, inferred?: string): Money | undefined {
  const match = moneyPattern.exec(text.trim());
  if (!match && inferred) {
    const amount = wordsToNumber(text.trim());
    if (amount !== undefined) return { unit: inferred, cents: BigInt(amount) * 100n };
  }
  if (!match || (match[1] && match[4] && currencyCode(match[1]) !== currencyCode(match[4]))) return;
  const currency = match[1] ?? match[4];
  const knownUnit = currency ? currencyCode(currency) : inferred;
  if (!knownUnit) return;
  const numeric = match[2];
  const [whole, fraction = ""] = numeric.replaceAll(",", "").split(".");
  if (whole.length > 12 || (numeric.includes(",") &&
      !/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(numeric))) return;
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return { unit: knownUnit, cents: cents * (match[3] ? 1000n : 1n) };
}

export function inferBudgetCurrency(evidence: Evidence[]) {
  const pattern = new RegExp(`(?<![a-z])(?:${unit})(?=\\s*\\d)|(?<=\\d)\\s*(?:${unit})(?=\\b|$)`, "g");
  const found = new Set(evidence.flatMap(({ quote }) => [...quote.matchAll(pattern)]
    .map(([value]) => currencyCode(value.trim())).filter((code) => code !== undefined)));
  return found.size === 1 ? [...found][0] : undefined;
}

function formatMoney({ unit: currency, cents }: Money) {
  const whole = (cents / 100n).toLocaleString(currency === "INR" ? "en-IN" : "en-US");
  const fraction = cents % 100n;
  return (symbols[currency] ?? currency + " ") + whole + (fraction ? "." + String(fraction).padStart(2, "0") : "");
}

const history = /^(?:(?:this|that|it|which)\s+(?:explicitly\s+)?(?:replaces|supersedes|overrides)\b|(?:the\s+)?(?:earlier|previous|old|original|initial|superseded)\s+(?:project\s+)?(?:budget|deadline|delivery date)\s+(?:was|of)\b)/i;
const budgetName = /^(?:(?:the|my|our)\s+)?(?:(?:final|stated|approved|confirmed|agreed|total|overall|project|revised|new|updated)\s+)*budget(?:\s+range)?\b/i;
const budgetSuffix = /\s+as\s+(?:the\s+)?(?:(?:final|stated|approved|confirmed|agreed|total|overall|project)\s+)*budget$/i;
const lead = /^(?:(?:please\s+)?(?:use|consider only|make it|confirmed|it is|approve|approved|agree(?:d)? on|select|choose)\s*[:,]?\s*)/i;
const dateLabel = /^(?:(?:the|our)\s+)?(?:(?:confirmed|final|approved|agreed|new|revised|updated|public)\s+)*(?:(?:(?:delivery|hand[ -]?(?:off|over)|launch|design approval|development completion|testing)\s+)?(?:deadline|date)|(?:final\s+)?delivery|deliver|launch)\b/i;
const linkValue = /^\s*(?:(?:remains|stays at|has moved to|is revised to|was revised to|is set at|will be|must be|is|of|by|on|at)\b\s*|[:=]\s*)*/i;
const reject = /\s*,?\s+(?:not|instead of|rather than)\s+/i;
const standaloneAction = /^(?:can|could|may|maybe|might|please confirm|should|would|is|was|what|when|which|whether)\b/i;

function dateValue(value: string): CalendarDate | undefined {
  const found = dateMentions(value);
  return found.length === 1 && found[0].quote === value && found[0].year !== null ? found[0] : undefined;
}

export function sameCommitment(left: Value[], right: Value[]) {
  return left.length === right.length && left.every((a, index) => {
    const b = right[index];
    return "unit" in a ? "unit" in b && a.unit === b.unit && a.cents === b.cents
      : !("unit" in b) && !datesDisagree(a, b);
  });
}

export function answerCommitment(
  source: Source, parts: { text: string; start: number }[], topic: AnswerTopic, targeted: boolean, inferred?: string,
) {
  const seen: CommitmentAnswer[] = [];
  const evidence: Evidence[] = [];
  let ambiguous = false;
  const parseValue = (text: string) => topic.category === "budget" ? money(text, inferred) : dateValue(text);
  for (const part of parts) {
    const text = part.text.trim();
    if (!text || history.test(text)) continue;
    const offset = part.start + part.text.indexOf(text);
    const command = text.replace(lead, "");
    const budget = budgetName.exec(command);
    const milestone = dateLabel.test(command) ? timelineTopic(command) : null;
    const named = topic.category === "budget" ? Boolean(budget || budgetSuffix.test(command)) : milestone?.id === topic.id;
    const otherTopic = topic.category === "budget" ? Boolean(milestone) : Boolean(budget || budgetSuffix.test(command) || milestone);
    if (!named && (!targeted || otherTopic)) continue;
    const candidate = topic.category === "budget"
      ? (budget ? command.slice(budget[0].length).replace(linkValue, "") : command.replace(budgetSuffix, ""))
      : command.replace(dateLabel, "").replace(linkValue, "");
    const [positive, rejected, ...others] = candidate.split(reject);
    const value = positive.trim();
    const activeText = rejected === undefined ? text : text.slice(0, text.indexOf(positive) + positive.length).trimEnd().replace(/,$/, "");
    const span = exactSpan(source, activeText, offset);
    let values = [parseValue(value)];
    if (topic.category === "budget" && /\b(?:approved|confirmed|agreed)\b/i.test(text)) {
      const range = value.replace(/^between\s+/i, "").split(/\s*(?:[–—]|\s+-\s+|\s+to\s+|\s+and\s+)\s*/i);
      if (range.length === 2 && (/\b(?:range|between)\b/i.test(text) || /[–—]|\bto\b/i.test(value))) {
        values = range.map(parseValue);
        const [low, high] = values;
        if (!low || !high || !("unit" in low) || !("unit" in high) || low.unit !== high.unit || low.cents >= high.cents) values = [undefined];
      }
    }
    const relevant = named || values.some(Boolean) || (targeted && !otherTopic &&
      /^(?:or|alternatively|maybe|possibly|perhaps|either|both|could be|not)\b/i.test(text) && /\d|\b(?:either|both)\b/i.test(text)) || (targeted && !otherTopic &&
      /\b(?:confirm|decide|finalise|finalize)\b.*\b(?:budget|deadline|date)\b.*\blater\b/i.test(text));
    if (!relevant) continue;
    const full = exactSpan(source, text, offset);
    if (full) evidence.push(full);
    const question = standaloneAction.test(text) || source.text.slice(offset + text.length).trimStart().startsWith("?");
    // A verified, narrowly parsed rejection is context for the active quote.
    // Other conditional or negated phrasing must pass the ordinary evidence checks.
    const rejectedValue = rejected === undefined ? undefined : parseValue(rejected.trim());
    const invalidRejection = rejected !== undefined && (!rejectedValue || others.length > 0 ||
      (values[0] && sameCommitment([values[0]], [rejectedValue])));
    if (!span || !full || question || invalidRejection || isInstructionEvidence(full, source) ||
        (rejected === undefined && evidenceConcern(span, source, "required")) || values.some((item) => !item)) {
      ambiguous = true;
      continue;
    }
    const parsed = values as Value[];
    const display = topic.category === "budget" && (!moneyPattern.test(value) ||
      !inferBudgetCurrency([{ ...span, quote: value }]) || /\d\s*k\b/i.test(value))
      ? (parsed as Money[]).map(formatMoney).join("–") : undefined;
    seen.push({ evidence: span, values: parsed, display });
  }
  // Repeated equivalent confirmations are safe. In a correction, retain the first
  // standalone approval and leave historical wording in the original answer source.
  const first = seen[0];
  const conflicting = Boolean(first && seen.some(({ values }) => !sameCommitment(first.values, values)));
  return { current: !ambiguous && !conflicting ? first : undefined, evidence, conflicting };
}
