import type { AuditMessages } from "../lib/server/semantic-audit";
import { decision, extraction, quote } from "./fixtures";

export const dependencyRequest = "Build a contact form and a gallery. Form fields are undecided. The gallery content is ready.";
export const dependencyInitial = extraction([
  decision("contact-form", "features", "Contact form", "contact form"),
  decision("gallery", "features", "Gallery", "a gallery"),
  decision("form-fields", "features", "Form fields", "Form fields are undecided",
    { status: "unclear", intent: "undecided", question: "Which form fields do you need?" }),
  decision("form-recipient", "features", "Form submission destination", null,
    { question: "Which inbox should receive submissions?" }),
]);
export const fieldsAnswer = "The form fields are name and email.";
export const fieldsExtraction = extraction([
  decision("form-fields", "features", "Form fields: name and email", null,
    { status: "confirmed", intent: "required", evidence: [quote("form fields are name and email", "answer-1")] }),
]);
export const contradictoryAnswer = "Send submissions to bookings@example.test. The form fields are name and phone.";
export const contradictoryExtraction = extraction([
  decision("form-recipient", "features", "Form submission destination", null, { status: "confirmed", intent: "required",
    evidence: [quote("Send submissions to bookings@example.test", "answer-2")] }),
  decision("form-fields", "features", "Form fields: name and phone", null, { status: "confirmed", intent: "required",
    evidence: [quote("form fields are name and phone", "answer-2")] }),
]);

export const auditSupported = async (messages: AuditMessages) => {
  const { decisions } = JSON.parse(messages[1].content) as { decisions: { id: string; evidence: { index: number }[] }[] };
  return { decisions: decisions.map(({ id, evidence }) => ({
    id, verdict: "supported", issue: "none", explanation: "Supported in the fictional provider fixture.",
    evidence: evidence.map(({ index }) => index),
  })) };
};
