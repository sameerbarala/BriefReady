import { describe, expect, it } from "vitest";
import { applyClarification, deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { verifyEvidence } from "../lib/evidence";
import { reconcileVerifiedDecisions } from "../lib/reconciliation";
import { decision, extraction, quote } from "./fixtures";
import { inventoryExtraction, inventoryRequest } from "./inventory-coverage-fixture";

const source = (text: string) => ({ id: "request", kind: "request" as const, text, questionId: null });
const compound = inventoryExtraction.decisions[0].evidence[0].quote;
const restriction = inventoryExtraction.decisions[3].evidence[0].quote;

describe("inventory consistency", () => {
  it("preserves a classified constraint, its rendered wording, and both source spans", () => {
    const input = extraction(inventoryExtraction.decisions.map((row) =>
      row.key === "admin-delete" ? { ...row, category: "constraints" as const, description: "Admin-only product deletion" } : row));
    const result = deriveAnalysis(initialSnapshot({ ...input, summary: [quote(compound)] }, source(inventoryRequest)));
    expect(result.summary).not.toContain(compound);
    const permission = result.requirements.find(({ key }) => key === "admin-delete");
    expect(permission).toMatchObject({ category: "constraints", status: "confirmed" });
    expect(permission?.evidence.map(({ quote }) => quote)).toEqual([restriction, compound]);
    const constraints = result.brief.markdown.split("## Constraints\n")[1].split(/^## /m)[0];
    expect(constraints).toContain(restriction);
    expect(constraints).not.toContain(compound);
    expect(result.dependencies?.edges).toContainEqual(expect.objectContaining({
      from: "decision:decision-admin-delete", to: "activity:verify-decision-admin-delete",
    }));
    expect(result.deliverables.some(({ description }) => /staff.*delet/i.test(description))).toBe(false);
    expect(result.deliverables.map(({ description }) => description)).toEqual(expect.arrayContaining([
      "staff can add products", "staff can update products",
    ]));
  });

  it("does not let an overbroad extracted conflict block unrelated actions sharing a quote", () => {
    const input = { ...inventoryExtraction, conflicts: [{
      keys: ["product-add", "product-update", "admin-delete"], explanation: "Confirm product permissions",
      evidence: [quote(compound), quote(restriction)],
    }] };
    const result = deriveAnalysis(initialSnapshot(input, source(inventoryRequest)));
    expect(result.conflicts).toHaveLength(2);
    expect(result.deliverables.map(({ description }) => description)).toEqual(expect.arrayContaining([
      "staff can add products", "staff can update products",
    ]));
  });

  it("recovers separate planning details after splitting the compound product capability", () => {
    const input = extraction([decision("compound", "scope", "Maintain the store's catalogue", compound)]);
    const result = deriveAnalysis(initialSnapshot(input, source(inventoryRequest)));
    expect(result.questions.map(({ text }) => text)).toEqual(expect.arrayContaining([
      "Which fields are required on each product record?",
      "At what stock level should an alert trigger?",
      "Which users should receive low-stock alerts?",
      "How should low-stock alerts be delivered?",
    ]));
  });

  it("separates unanswered alert delivery from a specified threshold and recipient", () => {
    const result = deriveAnalysis(initialSnapshot(inventoryExtraction, source(
      inventoryRequest + " Product record fields are name, SKU and price. Send low-stock alerts to inventory managers whenever stock drops below 5 units.",
    )));
    const planning = result.requirements.filter(({ status, key }) => status === "missing" &&
      /product-fields|stock-threshold|alert-recipient|alert-channel/.test(key));
    expect(planning.map(({ key }) => key)).toEqual(["coverage-alert-channel"]);
    expect(result.dependencies?.edges).toContainEqual(expect.objectContaining({
      from: "decision:decision-coverage-alert-channel", to: "activity:stock-alert",
    }));
  });

  it("does not create redundant questions for equivalent or compound wording", () => {
    const input = extraction([...inventoryExtraction.decisions,
      decision("item-information", "features", "Catalogue data", null, { question: "What information must each item store?" }),
      decision("other-fields", "scope", "Product fields", null, { question: "Which attributes should the product record contain?" }),
      decision("stock-alert-routing", "constraints", "Low-stock notifications", null, {
        question: "Whom should we notify about low stock and by what method?",
      }),
    ]);
    const result = deriveAnalysis(initialSnapshot(input, source(inventoryRequest)));
    expect(result.requirements.filter(({ status, key }) => status === "missing" &&
      /item-information|other-fields|product-fields/.test(key))).toHaveLength(1);
    expect(result.questions.filter(({ text }) => /which users should receive/i.test(text))).toHaveLength(1);
    expect(result.questions.filter(({ text }) => /how should low-stock alerts/i.test(text))).toHaveLength(1);
  });

  it("shows one planning question even when extraction also has a grounded unclear row", () => {
    const input = extraction([...inventoryExtraction.decisions,
      decision("when-to-warn", "features", "Stock alert thresholds", compound,
        { status: "unclear", question: "How low should stock get before a warning?" }),
    ]);
    const result = deriveAnalysis(initialSnapshot(input, source(inventoryRequest)));
    expect(result.requirements.some(({ key }) => key === "when-to-warn")).toBe(true);
    expect(result.questions.filter(({ text }) => /how low|at what stock level/i.test(text)).map(({ text }) => text))
      .toEqual(["At what stock level should an alert trigger?"]);
  });

  it("retains separate permission, budget and date conflicts and exact evidence when permission is answered", () => {
    const request = inventoryRequest + " Staff can delete products.";
    const snapshot = initialSnapshot(inventoryExtraction, source(request));
    const result = deriveAnalysis(snapshot);
    const permission = result.questions.find(({ text }) => text.startsWith("Who should be allowed"));
    expect(permission?.priority).toBe("high");
    expect(result.conflicts).toHaveLength(3);
    expect(result.deliverables.map(({ description }) => description)).toEqual(expect.arrayContaining([
      "staff can add products", "staff can update products",
    ]));
    const answer = { id: "answer-1", kind: "clarification" as const,
      text: "Only supervisors can delete products.", questionId: permission!.id };
    const after = deriveAnalysis(applyClarification(snapshot, extraction([]), answer, permission!));
    expect(after.conflicts.map(({ requirementIds }) => requirementIds.map((id) =>
      after.requirements.find((row) => row.id === id)?.category).join())).toEqual(expect.arrayContaining(["budget", "timeline"]));
    expect(after.conflicts).toHaveLength(2);
    expect(after.questions.find(({ id }) => id === permission!.id)?.status).toBe("resolved");
    const resolved = after.requirements.find(({ id }) => id === permission!.requirementId)!;
    expect(resolved.evidence.map(({ quote }) => quote)).toEqual(expect.arrayContaining([
      answer.text, restriction, "Staff can delete products",
    ]));
    expect(resolved.evidence.every((span) => verifyEvidence(span, after.sources)?.start === span.start)).toBe(true);
  });
});

describe("grounded alternatives", () => {
  it.each([
    ["portal", "view, edit and publish documents", "Reviewers alone may publish documents", "publish documents"],
    ["platform", "create, view and cancel appointments", "Only supervisors are allowed to cancel appointments", "cancel appointments"],
    ["website", "add, edit and remove bookings", "Only managers are authorized to remove bookings", "remove bookings"],
  ])("keeps an exclusive permission as a sourced constraint for a %s", (surface, actions, limit, action) => {
    const broad = `The ${surface} must allow staff to ${actions}`;
    const text = `${broad}. The following restriction qualifies the broader permission. ${limit}.`;
    const result = deriveAnalysis(initialSnapshot(extraction([]), source(text)));
    expect(result.requirements).toContainEqual(expect.objectContaining({
      category: "constraints", status: "confirmed", description: limit,
      evidence: [expect.objectContaining({ quote: limit }), expect.objectContaining({ quote: broad })],
    }));
    expect(result.deliverables.some(({ description }) => description.includes(action))).toBe(false);
    expect(result.brief.markdown.split("## Constraints")[1].split(/^## /m)[0]).toContain(limit);
  });

  it("does not ask for values supplied as fields, threshold, recipients and channel", () => {
    const text = inventoryRequest + " Required product fields include name and price. Notify inventory managers of low-stock alerts via email when stock drops below 12 units.";
    const result = deriveAnalysis(initialSnapshot(inventoryExtraction, source(text)));
    expect(result.questions.some(({ text }) => /fields are required|stock level should|users should receive|alerts be delivered/i.test(text))).toBe(false);
  });

  it("lets a differently keyed threshold answer resolve the existing decision and leave alert routing open", () => {
    const snapshot = initialSnapshot(inventoryExtraction, source(inventoryRequest));
    const question = deriveAnalysis(snapshot).questions.find(({ text }) => text.startsWith("At what stock level"))!;
    const answer = "Stock falls below 8 units";
    const updated = applyClarification(snapshot, extraction([
      decision("reorder-trigger", "features", "Stock falls below 8 units", null, {
        status: "confirmed", intent: "required", evidence: [quote(answer, "answer-1")],
      }),
    ]), { id: "answer-1", kind: "clarification", text: answer, questionId: question.id }, question);
    const result = deriveAnalysis(updated);
    expect(result.questions.find(({ id }) => id === question.id)?.status).toBe("resolved");
    expect(result.questions.some(({ text, status }) => status === "open" && /alerts be delivered/i.test(text))).toBe(true);
    expect(result.dependencies?.nodes).toContainEqual(expect.objectContaining({
      requirementId: question.requirementId,
    }));
  });
});

describe("conservative audit handoff", () => {
  it("gives an audit-disputed restriction a high-priority question without granting deletion or closing other conflicts", () => {
    const snapshot = initialSnapshot(inventoryExtraction, source(inventoryRequest));
    const audited = reconcileVerifiedDecisions({
      ...snapshot,
      requirements: snapshot.requirements.map((row) => row.key === "admin-delete" ? {
        ...row, semanticAudit: { verdict: "not_verified", issue: "conflict", availability: "completed",
          needsReview: true, explanation: "The two source statements differ." },
      } : row),
    });
    const result = deriveAnalysis(audited);
    const permission = result.questions.find(({ text }) => /^Who should be allowed/.test(text));
    expect(permission?.priority).toBe("high");
    expect(result.conflicts).toHaveLength(3);
    expect(result.deliverables.every(({ description }) => !/delete products/i.test(description))).toBe(true);
    const answer = { id: "answer-1", kind: "clarification" as const,
      text: "Only Admin users can delete products.", questionId: permission!.id };
    const updated = applyClarification(audited, extraction([]), answer, permission!);
    expect(updated.conflicts).toEqual(snapshot.conflicts);
  });

  it("recovers the literal alert action when an unresolved extraction only names it", () => {
    const input = extraction([...inventoryExtraction.decisions,
      decision("open-alert", "features", "Receive low-stock alerts", compound,
        { status: "unclear", question: "What stock level should trigger a warning?" }),
    ]);
    const result = deriveAnalysis(initialSnapshot(input, source(inventoryRequest)));
    expect(result.requirements).toContainEqual(expect.objectContaining({
      status: "confirmed", description: "receive low-stock alerts",
      evidence: [expect.objectContaining({ quote: compound })],
    }));
  });
});
