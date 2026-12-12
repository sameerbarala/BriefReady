import { expect, it } from "vitest";
import type { AnalysisSnapshot } from "../lib/analysis";
import type { Requirement } from "../lib/models";
import { clarificationAlias, reconcileVerifiedDecisions } from "../lib/reconciliation";
import { supportedAudit } from "./dependency-cases";

function row(key: string, description: string, quote?: string): Requirement {
  return { id: `decision-${key}`, key, description, category: quote ? "features" : "integrations",
    status: quote ? "confirmed" : "missing", intent: quote ? "required" : "undecided",
    question: quote ? "" : description, explanation: "", reviewReason: null, needsReview: false,
    semanticAudit: quote ? supportedAudit : undefined,
    evidence: quote ? [{ sourceId: "answer-1", start: 0, end: quote.length, quote, occurrence: null }] : [] };
}
const snapshot = (requirements: Requirement[]): AnalysisSnapshot =>
  ({ title: "", summary: "", sources: [], requirements, conflicts: [], clarifications: [], resolved: [] });

it("keeps other forms and related reliability requirements open", () => {
  const destination = row("answer", "Email recipient for booking form submissions", "Booking enquiries must be sent to enquiries@example.com.");
  const same = row("same", "Where booking enquiries should be sent");
  const contact = row("contact", "Email recipient for contact form submissions");
  const fallback = row("fallback", "Backup recipient for booking form submissions");
  const fields = row("fields", "Booking form fields");
  const reliability = row("reliability", "Email delivery reliability for booking form submissions");
  const generic = row("generic", "Form submission destination");
  const rows = [destination, same, contact, fallback, fields, reliability, generic];
  expect(clarificationAlias(destination, rows.slice(1), same)).toBe(same);
  expect(clarificationAlias(destination, [contact], contact)).toBeUndefined();
  expect(clarificationAlias(destination, [contact, same, generic], generic)).toBe(same);
  expect(reconcileVerifiedDecisions(snapshot(rows)).requirements).toEqual([destination, contact, fallback, fields, reliability, generic]);
});

it("keeps the remaining part of a compound question across independent project profiles", () => {
  const provider = row("provider", "Payment processor", "Connect checkout to Stripe for processing all online payments.");
  const questions = row("payments", "Payment provider and payment methods");
  const next = reconcileVerifiedDecisions(snapshot([provider, questions]));
  expect(next.requirements).toEqual([provider, {
    ...questions, description: "Payment methods", question: "Which payment methods should the store accept?", semanticAudit: undefined,
  }]);
  expect(next.resolved).toEqual([]);
});

it("keeps an explicitly disputed alias open despite a verified related claim", () => {
  const destination = row("answer", "Form submission destination", "Booking enquiries must be sent to enquiries@example.com.");
  const disputed = row("disputed", "Where booking enquiries should be sent");
  const prior = snapshot([destination, disputed]);
  prior.conflicts = [{ id: "conflict", requirementIds: [disputed.id], evidence: [], explanation: "Conflicting mailboxes." }];
  expect(reconcileVerifiedDecisions(prior)).toEqual(prior);
});
