import { describe, expect, it } from "vitest";
import { applyClarification, deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { decision, extraction } from "./fixtures";

describe("compound permissions and omitted actions", () => {
  it.each([
    ["products", "add", "update", "delete"],
    ["documents", "create", "edit", "publish"],
    ["appointments", "create", "view", "cancel"],
    ["payments", "create", "view", "approve"],
    ["accounts", "create", "edit", "remove"],
  ])("separates restricted and unrestricted actions on %s", (object, first, second, restricted) => {
    const broad = `The system must allow staff to ${first}, ${second} and ${restricted} ${object}`;
    const exclusive = `Only admins can ${restricted} ${object}`;
    const text = `${broad}. The following restriction qualifies the broader permission. ${exclusive}.`;
    const snapshot = initialSnapshot(extraction([
      decision("staff-first", "features", `Staff can ${first} ${object}`, broad),
      decision("staff-restricted", "features", `Staff can ${restricted} ${object}`, broad),
      decision("admin-restricted", "features", exclusive, exclusive),
    ]), { id: "request", kind: "request", text, questionId: null });
    const result = deriveAnalysis(snapshot);
    expect(result.requirements.find(({ key }) => key === "staff-restricted")?.semanticAudit?.verdict).toBe("unsupported");
    expect(result.deliverables.map(({ description }) => description.toLowerCase())).toEqual(expect.arrayContaining([
      `staff can ${first} ${object}`, `staff can ${second} ${object}`, exclusive.toLowerCase(),
    ]));
    expect(result.deliverables.map(({ description }) => description.toLowerCase())).not.toContain(`staff can ${restricted} ${object}`);
    for (const row of result.requirements) for (const { start, end, quote } of row.evidence) {
      expect(text.slice(start, end)).toBe(quote);
    }
  });

  it("rejects nominalized staff deletion and a compound permission paraphrase", () => {
    const broad = "The system must allow staff to add, update and delete products";
    const limit = "Only Admin users can delete products";
    const text = `${broad}. The following restriction qualifies the broader permission. ${limit}.`;
    const result = deriveAnalysis(initialSnapshot(extraction([
      decision("manage-products", "features", "Product additions, updates and deletion for staff", broad + "."),
      decision("staff-removal", "features", "Staff product removal", broad),
    ]), { id: "request", kind: "request", text, questionId: null }));
    for (const key of ["manage-products", "staff-removal"]) {
      expect(result.requirements.find((row) => row.key === key)?.semanticAudit?.verdict).toBe("unsupported");
    }
    expect(result.deliverables.map(({ description }) => description)).toEqual([
      "staff can add products", "staff can update products",
    ]);
    expect(result.requirements).toContainEqual(expect.objectContaining({
      category: "constraints", status: "confirmed", description: limit,
    }));
    expect(result.brief.markdown.split("## Constraints")[1].split(/^## /m)[0]).toContain(limit);
  });

  it("recovers omitted low-stock alerts despite a shared source quotation", () => {
    const quote = "The system must allow staff to add, update and delete products, track stock levels and receive low-stock alerts";
    const text = `${quote}. Only Admin users can delete products.`;
    const result = deriveAnalysis(initialSnapshot(extraction([
      decision("add-products", "features", "Staff can add products", quote),
    ]), { id: "request", kind: "request", text, questionId: null }));
    expect(result.deliverables.find(({ description }) => description === "receive low-stock alerts")?.evidence[0].quote).toBe(quote);
    expect(result.questions.map(({ text }) => text)).toEqual(expect.arrayContaining([
      "At what stock level should an alert trigger?",
      "Which users should receive low-stock alerts?",
      "How should low-stock alerts be delivered?",
    ]));
    expect(result.dependencies?.nodes.some(({ id }) => id === "activity:stock-alert")).toBe(true);
  });
  it("keeps an explicit standalone permission conflict open until a scoped answer", () => {
    const grant = "Staff can delete products";
    const limit = "Only admins can delete products";
    const text = `${grant}. ${limit}. The final project budget is ₹20,000. The final project budget is ₹25,000.`;
    const snapshot = initialSnapshot(extraction([
      decision("grant", "features", grant, grant),
      decision("restriction", "features", limit, limit),
    ]), { id: "request", kind: "request", text, questionId: null });
    const result = deriveAnalysis(snapshot);
    const question = result.questions.find(({ text }) => text.startsWith("Who should be allowed"));
    expect(question?.priority).toBe("high");
    expect(result.deliverables).toHaveLength(0);
    expect(snapshot.conflicts).toHaveLength(2);
    const clarified = applyClarification(snapshot, extraction([]),
      { id: "answer-1", kind: "clarification", text: "Only supervisors can delete products.", questionId: question!.id }, question!);
    const resolved = deriveAnalysis(clarified);
    expect(resolved.conflicts).toHaveLength(1);
    expect(resolved.conflicts[0].evidence.map(({ quote }) => quote).join(" ")).toContain("₹25,000");
    expect(resolved.deliverables.find(({ requirementId }) => requirementId === question!.requirementId)?.description)
      .toBe("Only supervisors can delete products.");
    expect(resolved.requirements.find(({ id }) => id === question!.requirementId)?.evidence).toHaveLength(3);
    expect(snapshot.conflicts).toHaveLength(2);
  });
});

describe("cross-domain current scope and planning", () => {
  it.each([
    ["inventory system", "Staff can update product records"],
    ["travel agency website", "Agents can create itineraries"],
    ["e-commerce application", "Customers can cancel orders"],
    ["hospital appointment system", "Patients can cancel appointments"],
    ["employee leave system", "Managers can approve leave requests"],
    ["educational platform", "Tutors can edit lesson plans"],
    ["restaurant website", "Chefs can update menus"],
    ["delivery tracker", "Dispatchers can track delivery status"],
    ["event management system", "Organizers can publish event schedules"],
    ["printed exhibition brief", "Editors can approve proof revisions"],
  ])("keeps the reviewed action and planning for a %s", (_domain, action) => {
    const optional = "An approval dashboard is optional";
    const future = "A reporting module may be added next year";
    const excluded = "Do not include online payments";
    const text = `${action}. ${optional}. ${future}. ${excluded}.`;
    const result = deriveAnalysis(initialSnapshot(extraction([
      decision("reviewed-action", "features", action, action),
    ]), { id: "request", kind: "request", text, questionId: null }));
    expect(result.deliverables).toHaveLength(1);
    expect(result.deliverables[0]).toMatchObject({ description: action, evidence: [{ quote: action, start: 0, end: action.length }] });
    expect(result.dependencies?.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: "decision:decision-reviewed-action", origin: "inferred" }),
    ]));
    const mandatory = result.brief.markdown.split("## Deliverables")[1].split("## Features")[0];
    for (const other of [optional, future, excluded]) expect(mandatory).not.toContain(other);
    expect(result.brief.markdown).toContain("## Optional features");
    expect(result.brief.markdown).toContain("## Future scope");
    expect(result.brief.markdown).toContain("## Explicit exclusions");
  });
});
