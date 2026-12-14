import type { Extraction, Requirement, Source } from "./models";
import { closedPlanningValue, planningDecisionTopics, planningDetails, planningTopics } from "./planning-coverage";

const bareAmount = /^\s*[₹$£€]?\s*\d[\d,.]*\s*(?:k|lakh|lakhs)?[.!]?\s*$/i;

export function isBareBudgetAnswer(target: Requirement | undefined, answer: string) {
  return target?.category === "budget" && bareAmount.test(answer);
}

export function scopedClarification(target: Requirement | undefined, answer: string) {
  if (!target) return;
  const topics = planningDecisionTopics(target);
  if (topics.length !== 1) return;
  const topic = topics[0];
  return closedPlanningValue(topic, answer) ? topic : undefined;
}

export function clarificationContext(rows: Requirement[], target: Requirement, answer: string) {
  const topic = scopedClarification(target, answer);
  if (!topic) return isBareBudgetAnswer(target, answer)
    ? rows.filter((row) => row.category === "budget" || row.category === "constraints") : rows;
  return rows.filter((row) => row.id === target.id || row.category === "constraints" || row.intent === "excluded" ||
    planningTopics(`${row.description} ${row.question}`).length > 0 ||
    /\b(?:low[- ]stock alerts?|stock notifications?)\b/i.test(row.description));
}

// An exact, quoted replacement binds one agreed subject and one new clause.
// The proposed new clause still needs grounding and semantic verification.
export function quotedReplacement(answer: string) {
  const match = /^replace\s+["“]([^"“”\r\n]+)["”]\s+with\s+["“]([^"“”\r\n]+)["”][.]?$/i.exec(answer.trim());
  return match && match[1] !== match[2] ? { old: match[1], next: match[2] } : undefined;
}


export function localPlanningPatch(target: Requirement, source: Source) {
  if (target.status !== "missing" || !scopedClarification(target, source.text)) return;
  return constrainClarificationPatch({
    isProjectRequest: true, title: null, summary: [], decisions: [], conflicts: [],
  }, target, source);
}

export function constrainClarificationPatch(output: Extraction, target: Requirement, source: Source): Extraction {
  const topic = scopedClarification(target, source.text);
  if (topic) {
    // The narrow grammar consumed the whole answer, so unrelated model
    // proposals cannot affect another decision. Exact wording still goes to audit.
    const proposed = output.decisions.find(({ key, category, status, intent, description }) =>
      key === target.key && category === target.category && status === "confirmed" && intent === "required" &&
      planningTopics(description).join() === topic);
    return { ...output, isProjectRequest: true, conflicts: [], decisions: [{
      key: target.key, category: target.category, status: "confirmed", intent: "required",
      description: proposed?.description ?? planningDetails[topic].description,
      question: "", explanation: "", needsReview: false,
      evidence: [{ sourceId: source.id, quote: source.text.trim(), occurrence: null }],
    }] };
  }
  if (isBareBudgetAnswer(target, source.text)) {
    return { ...output, decisions: output.decisions.filter(({ key, category }) => key === target.key && category === "budget"),
      conflicts: output.conflicts.filter(({ keys }) => keys.every((key) => key === target.key)) };
  }
  return output;
}
