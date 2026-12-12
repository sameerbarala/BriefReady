import { clauses, exactSpan } from "./coverage";
import type { Evidence, Source } from "./models";

export function budgetEvidence(span: Evidence, source: Source) {
  const clause = clauses(source.text).find(({ start, end }) => start <= span.start && end >= span.end);
  const quote = clause?.text.trim();
  return quote && clause ? exactSpan(source, quote, clause.start + clause.text.indexOf(quote)) ?? span : span;
}

export function budgetMeaning(text: string) {
  if (/\b(?:recurring|monthly|annual(?:ly)?|per (?:month|year|week)|\/month)\b/i.test(text)) return "Recurring charge";
  if (/\b(?:allocated|allocation|set aside|budget for (?!the (?:whole|full|entire) project)|(?:hosting|support|maintenance|design|development|testing|marketing|licensing) budget)\b/i.test(text)) return "Budget allocation";
  if (/\b(?:maximum|ceiling|cap(?:ped)?|not exceed|no more than|at most|up to)\b/i.test(text)) return "Maximum budget";
  if (/\b(?:minimum|floor|at least|no less than)\b/i.test(text)) return "Minimum budget";
  if (/\b(?:range|between)\b|\d\s*(?:[–—]|to)\s*(?:[₹$£€]|\d)/i.test(text)) return "Budget range";
  if (/\b(?:estimated?|roughly|around|approximately|indicative)\b/i.test(text)) return "Estimated budget";
  if (/\b(?:proposed|proposes|proposal)\b/i.test(text)) return "Proposed budget";
  if (/\b(?:approved|agreed|confirmed)\b/i.test(text)) return "Approved budget";
  if (/\bbudget\b/i.test(text)) return "Stated budget";
}

export function budgetQualifier(text: string) {
  const meaning = budgetMeaning(text);
  return meaning && !["Stated budget", "Approved budget", "Proposed budget"].includes(meaning) ? meaning : undefined;
}
