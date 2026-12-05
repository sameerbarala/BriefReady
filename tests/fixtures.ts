import type { Extraction, ProposedDecision, ProposedEvidence } from "../lib/models";

export const quote = (text: string, sourceId = "request", occurrence: number | null = null): ProposedEvidence =>
  ({ sourceId, quote: text, occurrence });

export function decision(key: string, category: ProposedDecision["category"], description: string, text: string | null, overrides: Partial<ProposedDecision> = {}): ProposedDecision {
  return {
    key, category, description, status: text ? "confirmed" : "missing",
    intent: text ? "required" : "undecided", evidence: text ? [quote(text)] : [],
    explanation: "", needsReview: false, question: "", ...overrides,
  };
}

export function extraction(decisions: ProposedDecision[], overrides: Partial<Extraction> = {}): Extraction {
  return { isProjectRequest: true, title: null, summary: [], decisions, conflicts: [], ...overrides };
}

export const demoRequest = "I need a five-page website, including a contact form. Please make the design modern.";
export const websiteExtraction = extraction([
  decision("page-count", "deliverables", "Five-page website", "five-page website"),
  decision("contact-form", "features", "Contact form", "a contact form"),
  decision("visual-style", "constraints", "Modern visual direction", "the design modern",
    { status: "unclear", question: "Which visual references match the direction you want?" }),
  decision("deadline-date", "timeline", "Launch deadline", null, { question: "What date should the website launch?" }),
]);
export const launchAnswer = "Please launch on 15 January 2027.";
export const launchExtraction = extraction([
  decision("deadline-date", "timeline", "Launch deadline", null, {
    status: "confirmed", intent: "required", evidence: [quote("launch on 15 January 2027", "answer-1")],
  }),
]);
