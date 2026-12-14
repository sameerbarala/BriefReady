import { expect, it, vi } from "vitest";
import { inspectDependencies } from "../lib/dependency-graph";
import { recordRevision } from "../lib/history";
import { analysisSchema, type AnalysisResult, type ClientQuestion } from "../lib/models";
import { planningDecisionTopics } from "../lib/planning-coverage";
import { createApi } from "../lib/server/api";
import { AppError } from "../lib/server/errors";
import type { AuditMessages } from "../lib/server/semantic-audit";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction } from "./fixtures";
import { inventory107, inventory107Extraction } from "./inventory107-fixture";

const body = (data: unknown) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});
const parse = async (response: Response) => {
  expect(response.status).toBe(200);
  return analysisSchema.parse(await response.json());
};
const question = (result: AnalysisResult, pattern: RegExp) => {
  const found = result.questions.find(({ text, status }) => status === "open" && pattern.test(text));
  expect(found, `Open question matching ${pattern}`).toBeDefined();
  return found!;
};
const rowFor = (result: AnalysisResult, selected: ClientQuestion) => result.requirements.find(({ id }) => id === selected.requirementId)!;
const gap = (key: string, label: string, text: string) => decision(key, "features", label, null, { status: "missing", intent: "undecided", question: text });

async function project(request = inventory107, initial = inventory107Extraction, audit: typeof auditSupported = auditSupported) {
  const extract = vi.fn(async (_messages: unknown, _signal: unknown, operation?: string) =>
    operation === "clarify" ? { ...extraction([]), isProjectRequest: false } : initial);
  const verify = vi.fn(audit);
  const api = createApi({ guard() {}, secret: () => "contextual-answer-fixture", provider: () => ({ extract, audit: verify }) });
  const state = await parse(await api.analyse(body({ request })));
  const clarify = (prior: AnalysisResult, selected: ClientQuestion, answer: string) =>
    api.clarify(body({ state: prior.state, questionId: selected.id, answer }));
  const answer = async (prior: AnalysisResult, selected: ClientQuestion, text: string) => parse(await clarify(prior, selected, text));
  return { api, state, extract, verify, answer, clarify };
}

it("resolves the seven inventory decisions from short answers and verifies each alert prerequisite", async () => {
  const { state, extract, verify, answer } = await project();
  const sample = [
    [/allowed to delete/i, "Only admin", /Only Admin users can delete products/i],
    [/stock level/i, "Below 10 units", /Trigger below 10 units/i],
    [/receive low-stock/i, "Admins only", /Admin only/i],
    [/low-stock alerts be delivered/i, "Email", /Email/],
    [/budget/i, "80000", /budget/i],
    [/delivery date/i, "10 March", /delivery date/i],
    [/fields are required/i, "Name, SKU, price, quantity, category", /Name, SKU, price, quantity, category/],
  ] as const;
  let current = state;
  let history = recordRevision(null, state, "Initial analysis", "Manual draft example", ["deliverable-staff-add"]);
  const watch = () => inspectDependencies(current.dependencies)?.activities.find(({ node }) => node.label === "Implement stock alert");
  const permissionId = state.conflicts.find(({ id }) => id.includes("permission"))!.id;
  for (const [index, [pattern, raw, meaning]] of sample.entries()) {
    const selected = question(current, pattern);
    const before = current;
    current = await answer(current, selected, raw);
    const entry = current.clarifications.at(-1)!;
    const row = rowFor(current, selected);
    expect(row.description).toMatch(meaning);
    expect(row.semanticAudit?.verdict).toBe("supported");
    expect(current.questions).toContainEqual(expect.objectContaining({ id: selected.id, status: "resolved" }));
    expect(entry).toMatchObject({ text: raw, question: selected.text, outcome: "resolved" });
    const exact = row.evidence.find(({ sourceId }) => sourceId === entry.id)!;
    expect(current.sources.find(({ id }) => id === exact.sourceId)?.text.slice(exact.start, exact.end)).toBe(exact.quote);
    expect(exact.quote).toBe(raw);
    expect(current.risks.some(({ requirementIds }) => requirementIds.includes(row.id))).toBe(false);
    if (index === 0) {
      expect(current.conflicts).toEqual(before.conflicts.filter(({ id }) => id !== permissionId));
      expect(current.requirements.filter(({ description, status }) => status === "confirmed" &&
        /staff.*(?:to |can )(?:add|update) products$/i.test(description))).toHaveLength(2);
      expect(row.evidence.slice(row.currentEvidenceCount).some(({ quote }) => /add, update and delete/.test(quote))).toBe(true);
    }
    if (index < 3) expect(watch()?.status).toBe("blocked");
    if (index >= 3) expect(watch()?.status).toBe("ready");
    const priorRows = before.requirements.filter(({ id }) => id !== row.id && before.deliverables.some(({ requirementId }) => requirementId === id));
    expect(current.requirements).toEqual(expect.arrayContaining(priorRows));
    history = recordRevision(history, current, "Client clarification", "Manual draft example", ["deliverable-staff-add"], entry.id);
  }
  expect(current.conflicts).toEqual([]);
  expect(current.brief.markdown).toContain("₹80,000");
  expect(current.brief.markdown).toContain("10 March 2027");
  expect(current.brief.markdown).toContain("Trigger below 10 units");
  expect(current.brief.markdown).toContain("Name, SKU, price, quantity, category");
  expect(current.readiness.percentage).toBeGreaterThan(state.readiness.percentage);
  expect(history.revisions).toHaveLength(8);
  expect(history.revisions[0].snapshot.conflicts).toHaveLength(3);
  expect(history.revisions.at(-1)).toMatchObject({ draft: "Manual draft example", done: ["deliverable-staff-add"] });
  expect(extract).toHaveBeenCalledTimes(1);
  expect(verify).toHaveBeenCalledTimes(5);
  expect(verify.mock.calls.slice(1).map(([messages]) => JSON.parse(messages[1].content).decisions.length)).toEqual([1, 1, 1, 1]);
});

it.each(["Only admin", "Admin only", "Admins", "Only administrators", "Only Admin users can delete products."])(
  "selects the exclusive permission with %s without calling the provider", async (raw) => {
    const { state, extract, verify, answer } = await project();
    const selected = question(state, /allowed to delete/);
    const final = await answer(state, selected, raw);
    expect(rowFor(final, selected)).toMatchObject({ description: "Only Admin users can delete products.", status: "confirmed" });
    expect(final.conflicts).toHaveLength(2);
    expect(extract).toHaveBeenCalledOnce();
    expect(verify).toHaveBeenCalledOnce();
  },
);

it.each(["80000", "80,000", "80k", "80 K", "Rs 80000", "Rs. 80,000", "INR 80000", "₹80,000", "Eighty thousand"])(
  "normalizes %s to the same existing budget option", async (raw) => {
    const { state, extract, verify, answer } = await project();
    const selected = question(state, /budget/);
    const final = await answer(state, selected, raw);
    expect(rowFor(final, selected)).toMatchObject({ status: "confirmed", commitmentDisplay: expect.stringContaining("₹80,000") });
    expect(final.clarifications.at(-1)?.text).toBe(raw);
    expect(final.conflicts).toHaveLength(2);
    expect(extract).toHaveBeenCalledOnce();
    expect(verify).toHaveBeenCalledOnce();
  },
);

it.each(["10 March", "10 Mar", "March 10", "10 March 2027", "2027-03-10", "The second option"])(
  "selects the unique existing date option with %s", async (raw) => {
    const { state, extract, verify, answer } = await project();
    const selected = question(state, /delivery date/);
    const final = await answer(state, selected, raw);
    expect(rowFor(final, selected)).toMatchObject({ status: "confirmed", commitmentDisplay: expect.stringContaining("10 March 2027") });
    expect(final.clarifications.at(-1)?.text).toBe(raw);
    expect(final.conflicts).toHaveLength(2);
    expect(extract).toHaveBeenCalledOnce();
    expect(verify).toHaveBeenCalledOnce();
  },
);

it.each([
  ["Below 10", "below 10"], ["Less than 10", "below 10"], ["When quantity falls below ten", "below 10"],
  ["10 or below", "at or below 10"], ["At or below 17 items", "at or below 17 items"],
])("interprets comparison and quantity in %s", async (raw, meaning) => {
  const { state, verify, answer } = await project();
  const selected = question(state, /stock level/i);
  const final = await answer(state, selected, raw);
  expect(rowFor(final, selected).description).toBe(`Low-stock threshold: Trigger ${meaning}.`);
  expect(planningDecisionTopics(rowFor(final, selected))).toEqual(["stock-threshold"]);
  expect(verify).toHaveBeenCalledTimes(2);
});

it("records the value without guessing the operator and verifies both raw answers after follow-up", async () => {
  const { state, answer, extract, verify } = await project();
  const threshold = question(state, /stock level/i);
  const partial = await answer(state, threshold, "10");
  expect(rowFor(partial, threshold)).toMatchObject({ status: "unclear", description: expect.stringContaining("10") });
  expect(partial.clarifications.at(-1)?.outcome).toBe("open");
  expect(verify).toHaveBeenCalledOnce();
  const followUp = question(partial, /below 10, or at or below/);
  const finished = await answer(partial, followUp, "At or below");
  expect(rowFor(finished, threshold)).toMatchObject({ status: "confirmed", currentEvidenceCount: 2,
    description: "Low-stock threshold: Trigger at or below 10.", semanticAudit: { evidenceIndices: [0, 1] } });
  expect(finished.clarifications.map(({ text, outcome }) => [text, outcome])).toEqual([["10", "resolved"], ["At or below", "resolved"]]);
  expect(verify).toHaveBeenCalledTimes(2);
  expect(extract).toHaveBeenCalledOnce();
});

it.each([
  ["Admin", "Admin."], ["Admins only", "Admin only."], ["Staff", "Staff."], ["Both", "both roles (Admin and Staff)."],
  ["All users", "all users (Admin and Staff)."], ["Admin and Staff", "Admin and Staff."],
])("uses the signed project's known recipients for %s", async (raw, meaning) => {
  const { state, answer, extract } = await project();
  const selected = question(state, /receive low-stock/);
  const final = await answer(state, selected, raw);
  expect(rowFor(final, selected).description).toBe(`Recipients for low-stock alerts: ${meaning}`);
  expect(extract).toHaveBeenCalledOnce();
});

it.each([
  ["Email", "Email"], ["SMS", "SMS"], ["WhatsApp", "WhatsApp"], ["Push notifications", "Push notifications"],
  ["In-app", "In-app notifications"], ["Email and SMS", "Email and SMS"], ["- SMS\n- WhatsApp", "SMS and WhatsApp"],
])("interprets the delivery answer %s without adding channels", async (raw, meaning) => {
  const { state, answer, extract } = await project();
  const selected = question(state, /low-stock alerts be delivered/);
  const final = await answer(state, selected, raw);
  expect(rowFor(final, selected).description).toBe(`Delivery channels for low-stock alerts: ${meaning}.`);
  expect(extract).toHaveBeenCalledOnce();
});

const portal = "Build a school admissions portal. The system must support two user roles: Coordinators and Guardians.";
const portalExtraction = extraction([
  decision("portal", "scope", "Build a school admissions portal", "Build a school admissions portal"),
  gap("waitlist", "Waitlist reminders", "Should waitlist reminders be included in the current release?"),
  gap("admission-fields", "Admission record fields", "Which fields are required on each admission record?"),
  gap("admission-recipients", "Admissions notification recipients", "Which roles should receive application notifications?"),
  gap("admission-channel", "Admissions notification channel", "How should application notifications be sent?"),
  gap("admission-threshold", "Admissions capacity threshold", "Below what number of places should the notification trigger (in units)?"),
]);

it.each([
  ["Yes", "required"], ["Yes, include it", "required"], ["Include waitlist reminders in the current release.", "required"],
  ["No", "excluded"], ["No, exclude it", "excluded"], ["Not now", "excluded"], ["Later", "future"],
])("applies %s to a specific binary feature question and keeps exact evidence", async (raw, intent) => {
  const { state, answer, verify, extract } = await project(portal, portalExtraction);
  const selected = question(state, /waitlist reminders be included/);
  const final = await answer(state, selected, raw);
  expect(rowFor(final, selected)).toMatchObject({ intent, status: "confirmed", evidence: [expect.objectContaining({ quote: raw })] });
  expect(final.deliverables.some(({ requirementId }) => requirementId === selected.requirementId)).toBe(intent === "required");
  expect(final.clarifications.at(-1)?.outcome).toBe("resolved");
  expect(extract).toHaveBeenCalledOnce();
  expect(verify).toHaveBeenCalledTimes(2);
});

it("handles arbitrary project roles, wording, bullet lists and duplicates in a different domain", async () => {
  const { state, answer, extract, verify } = await project(portal, portalExtraction);
  const recipients = question(state, /roles should receive application/);
  const fields = question(state, /fields are required.*admission/);
  const channel = question(state, /notifications be sent/);
  const threshold = question(state, /number of places/);
  let current = await answer(state, recipients, "Guardian only");
  expect(rowFor(current, recipients).description).toBe("Recipients for application notifications: Guardians only.");
  const bullets = " \n- Student ID\n- Requested course\n- Guardian email\n- Student ID  ";
  current = await answer(current, fields, bullets);
  expect(current.sources.at(-1)?.text).toBe(bullets);
  expect(rowFor(current, fields).description).toBe("Required fields for each admission record: Student ID, Requested course, Guardian email.");
  current = await answer(current, channel, "Slack");
  current = await answer(current, threshold, "27");
  expect(rowFor(current, threshold).description).toContain("below 27 units");
  const duplicate = await answer(current, threshold, "27");
  expect(duplicate.revisionId).toBe(current.revisionId);
  expect(duplicate.clarifications).toHaveLength(4);
  expect(extract).toHaveBeenCalledOnce();
  expect(verify).toHaveBeenCalledTimes(5);
});

it.each(["Maybe", "Not sure", "Whatever is best", "Around 80k, possibly more", "Yes", "USD 80000"])(
  "leaves the budget commitment open for %s without changing other decisions", async (raw) => {
    const { state, answer, extract, verify } = await project();
    const selected = question(state, /budget/);
    const final = await answer(state, selected, raw);
    expect(final.clarifications.at(-1)).toMatchObject({ outcome: "open", text: raw,
      followUp: "What exact amount and currency should we record for this budget?" });
    expect(final.questions).toEqual(state.questions);
    expect(final.requirements).toEqual(state.requirements);
    expect(final.conflicts).toEqual(state.conflicts);
    expect(extract).toHaveBeenCalledOnce();
    expect(verify).toHaveBeenCalledOnce();
  },
);

it.each(["Soon", "Next month", "03/10/2027"])("keeps ambiguous date %s open", async (raw) => {
  const { state, answer } = await project();
  const selected = question(state, /delivery date/);
  const final = await answer(state, selected, raw);
  expect(final.clarifications.at(-1)?.outcome).toBe("open");
  expect(final.conflicts).toEqual(state.conflicts);
});

it("rejects unrelated text through the broader extraction path", async () => {
  const { state, clarify, extract, verify } = await project();
  const response = await clarify(state, question(state, /low-stock alerts be delivered/), "The match ended in a draw yesterday.");
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ error: { code: "unrelated_answer" } });
  expect(extract).toHaveBeenCalledTimes(2);
  expect(verify).toHaveBeenCalledOnce();
});

it("keeps prerequisites blocked on audit failure and retries only verification of the same answer", async () => {
  const audit = vi.fn(auditSupported).mockImplementationOnce(auditSupported)
    .mockRejectedValueOnce(new AppError("provider_rate_limit", 429, "Fixture rate limit", true, 5));
  const { state, answer, extract, api } = await project(inventory107, inventory107Extraction, audit);
  const selected = question(state, /stock level/i);
  const pending = await answer(state, selected, "Below 10 units");
  expect(pending.clarifications.at(-1)?.outcome).toBe("pending_verification");
  expect(pending.deliverables.some(({ requirementId }) => requirementId === selected.requirementId)).toBe(false);
  const retried = await parse(await api.clarify(body({ action: "verify", state: pending.state, projectId: pending.projectId,
    revisionId: pending.revisionId, answerId: pending.clarifications.at(-1)?.id })));
  expect(retried.clarifications).toHaveLength(1);
  expect(retried.clarifications.at(-1)?.outcome).toBe("resolved");
  expect(extract).toHaveBeenCalledOnce();
  expect(audit).toHaveBeenCalledTimes(3);
  const payload = JSON.parse((audit.mock.calls.at(-1)?.[0] as AuditMessages)[1].content);
  expect(payload).toMatchObject({ decisions: [{ id: selected.requirementId, contextual: true }],
    questions: [{ sourceId: "answer-1", question: selected.text, requirementId: selected.requirementId }] });
});

it("uses an arbitrary currency and keeps a shared month and day ambiguous across different years", async () => {
  const request = "Build a group booking portal. The final budget is CAD 13,750. The final budget is CAD 19,500. " +
    "The public launch date is 6 July 2028. The public launch date is 6 July 2029.";
  const input = extraction([decision("portal", "scope", "Build a group booking portal", "Build a group booking portal")]);
  const { state, answer, extract, verify } = await project(request, input);
  const budget = question(state, /budget/);
  const launch = question(state, /launch/);
  const priced = await answer(state, budget, "19500");
  expect(rowFor(priced, budget)).toMatchObject({ status: "confirmed", commitmentDisplay: expect.stringContaining("CAD 19,500") });
  expect(rowFor(priced, budget).evidence.map(({ quote }) => quote)).toContain("The final budget is CAD 13,750");
  const pending = await answer(priced, launch, "6 July");
  expect(pending.clarifications.at(-1)?.outcome).toBe("open");
  const dated = await answer(pending, launch, "2029-07-06");
  expect(rowFor(dated, launch).commitmentDisplay).toContain("6 July 2029");
  expect(dated.conflicts).toEqual([]);
  expect(extract).toHaveBeenCalledOnce();
  expect(verify).toHaveBeenCalledOnce();
});

it("uses the signed question for a novel short phrase and requires the audit to cite that answer", async () => {
  const request = "Build a guest booking portal.";
  const input = extraction([decision("portal", "scope", "Build a guest booking portal", "Build a guest booking portal"),
    gap("check-in", "Check-in method", "Which check-in method should guests use?")]);
  const extract = vi.fn().mockResolvedValueOnce(input).mockResolvedValueOnce(extraction([
    decision("check-in", "features", "Guests must check in using a QR code", "QR", { evidence: [{ sourceId: "answer-1", quote: "QR", occurrence: null }] }),
  ]));
  const audit = vi.fn(auditSupported).mockImplementationOnce(auditSupported).mockImplementationOnce(async (messages) => {
    const { decisions } = JSON.parse(messages[1].content);
    return { decisions: [{ id: decisions[0].id, verdict: "supported", issue: "none", explanation: "Fixture omits the answer citation.", evidence: [] }] };
  });
  const api = createApi({ guard() {}, secret: () => "fictional-qr", provider: () => ({ extract, audit }) });
  const state = await parse(await api.analyse(body({ request })));
  const selected = question(state, /check-in method/);
  const pending = await parse(await api.clarify(body({ state: state.state, questionId: selected.id, answer: "QR" })));
  expect(pending.clarifications.at(-1)?.outcome).toBe("pending_verification");
  expect(pending.deliverables.some(({ requirementId }) => requirementId === selected.requirementId)).toBe(false);
  const verified = await parse(await api.clarify(body({ action: "verify", state: pending.state, projectId: pending.projectId,
    revisionId: pending.revisionId, answerId: "answer-1" })));
  expect(rowFor(verified, selected).description).toBe("Guests must check in using a QR code");
  expect(verified.clarifications.at(-1)).toMatchObject({ text: "QR", question: selected.text, outcome: "resolved" });
  expect(extract).toHaveBeenCalledTimes(2);
  expect(audit).toHaveBeenCalledTimes(3);
});

it("binds an affirmative answer to a single verified responsibility in another domain", async () => {
  const request = "Build a volunteer scheduling system.";
  const input = extraction([
    decision("schedule", "scope", "Build a volunteer scheduling system", "Build a volunteer scheduling system"),
    gap("identity", "Identity verification", "Should coordinators verify volunteer identity?"),
  ]);
  const extract = vi.fn().mockResolvedValueOnce(input).mockResolvedValueOnce(extraction([
    decision("identity", "features", "Coordinators must verify volunteer identity", "Yes", {
      evidence: [{ sourceId: "answer-1", quote: "Yes", occurrence: null }],
    }),
  ]));
  const audit = vi.fn(auditSupported);
  const api = createApi({ guard() {}, secret: () => "fictional-volunteers", provider: () => ({ extract, audit }) });
  const state = await parse(await api.analyse(body({ request })));
  const selected = question(state, /verify volunteer identity/);
  const final = await parse(await api.clarify(body({ state: state.state, questionId: selected.id, answer: "Yes" })));
  expect(rowFor(final, selected)).toMatchObject({ description: "Coordinators must verify volunteer identity", status: "confirmed" });
  expect(final.clarifications.at(-1)?.outcome).toBe("resolved");
  expect(audit).toHaveBeenCalledTimes(2);
});

it("preserves the scope of a signed pilot question without adding a current-release commitment", async () => {
  const request = "Build a CRM for a pilot programme.";
  const input = extraction([
    decision("crm", "scope", "Build a CRM for a pilot programme", "Build a CRM for a pilot programme"),
    gap("reminders", "Pilot reminders", "Do you want renewal reminders for the pilot?"),
  ]);
  const extract = vi.fn().mockResolvedValueOnce(input).mockResolvedValueOnce(extraction([
    decision("reminders", "features", "Include renewal reminders for the pilot", "Yes", {
      evidence: [{ sourceId: "answer-1", quote: "Yes", occurrence: null }],
    }),
  ]));
  const api = createApi({ guard() {}, secret: () => "fictional-crm", provider: () => ({ extract, audit: auditSupported }) });
  const state = await parse(await api.analyse(body({ request })));
  const selected = question(state, /renewal reminders/);
  const submission = { state: state.state, questionId: selected.id, answer: "Yes" };
  const tampered = await api.clarify(body({ ...submission, question: "Should renewal reminders be included in the current release?" }));
  expect(tampered.status).toBe(400);
  const final = await parse(await api.clarify(body(submission)));
  expect(rowFor(final, selected).description).toBe("Include renewal reminders for the pilot");
  expect(final.clarifications.at(-1)?.question).toBe(selected.text);
  expect(extract).toHaveBeenCalledTimes(2);
});
