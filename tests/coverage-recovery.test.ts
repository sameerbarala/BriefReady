import { describe, expect, it } from "vitest";
import { deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { auditSnapshot } from "../lib/server/semantic-audit";
import { createApi } from "../lib/server/api";
import { analysisSchema, type Source } from "../lib/models";
import { coverageCases, inventory, inventoryFixture } from "./coverage-cases";
import { decision, extraction } from "./fixtures";

const source = (text: string): Source => ({ id: "request", text, kind: "request", questionId: null });
const replay = (text: string, output = extraction([])) => deriveAnalysis(initialSnapshot(output, source(text)));
const normalize = (quote: string) => quote.toLowerCase();

describe("BR-014 through BR-016", () => {
  it.each(coverageCases)("recovers labelled source commitments for $id from incomplete extraction", ({ id, raw, statements }) => {
    const result = replay(raw, id === "inventory" ? inventoryFixture : extraction([]));
    for (const [quote, intent] of statements) {
      const row = result.requirements.find(({ evidence }) => evidence.some((span) => normalize(span.quote).includes(normalize(quote))));
      expect(row, quote).toMatchObject({ status: "confirmed", intent });
      for (const span of row!.evidence) expect(raw.slice(span.start, span.end)).toBe(span.quote);
    }
  });

  it("preserves the budget as a cap, stock threshold and manager recipient through audit and generated output", async () => {
    const api = createApi({ guard: () => {}, secret: () => "coverage-fixture-secret", provider: () => ({
      extract: async () => inventoryFixture,
      audit: async (messages) => {
        const { decisions } = JSON.parse(messages[1].content) as { decisions: { id: string; qualifier?: string; rendered: string }[] };
        expect(decisions).toHaveLength(8);
        expect(decisions.find(({ qualifier }) => qualifier === "conditional")?.rendered).toContain("Notify the manager only when stock falls below 10 units");
        expect(decisions.find(({ qualifier }) => qualifier === "maximum_budget")?.rendered).toContain("must not exceed ₹40,000");
        return { decisions: decisions.map(({ id }) => ({ id, verdict: "supported", issue: "none", explanation: "Grounded fixture.", evidence: [0] })) };
      },
    }) });
    const response = await api.analyse(new Request("http://localhost/api/analyse", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: inventory }),
    }));
    const result = analysisSchema.parse(await response.json());
    expect(result.requirements.filter(({ evidence, semanticAudit }) => evidence.length && semanticAudit?.verdict === "supported")).toHaveLength(8);
    expect(result.readiness).toMatchObject({ confirmed: 8, unclear: 0 });
    expect(result.requirements.find(({ key }) => key === "barcode-scanning")?.status).toBe("confirmed");
    expect(result.questions.some(({ text }) => /barcode|colour-coded/i.test(text))).toBe(false);
    expect(result.deliverables).toHaveLength(4);
    expect(result.deliverables.map(({ description }) => description)).toContain("Notify the manager only when stock falls below 10 units");
    expect(result.deliverables.every(({ description }) => !/budget|payments|optional|scanning/i.test(description))).toBe(true);
    expect(result.questions.filter(({ status }) => status === "open").length).toBeGreaterThan(0);
    expect(result.brief.markdown).toContain("## Optional features");
    expect(result.brief.markdown).toContain("## Future scope");
    expect(result.brief.markdown).toMatch(/## Budget\n\n- The budget must not exceed ₹40,000/);
  });

  it("distinguishes a price from a ceiling", () => {
    const fixed = "The total budget is ₹32,000";
    const result = replay(`Build a retail site. ${fixed}. The budget must not exceed ₹40,000.`, extraction([
      decision("fixed-price", "budget", "Fixed budget", fixed),
    ]));
    expect(result.conflicts).toEqual([]);
    const confirmedPrice = result.requirements.find(({ key }) => key === "fixed-price");
    expect(confirmedPrice?.status).toBe("confirmed");
    expect(confirmedPrice?.scopeQualifier).toBeUndefined();
    expect(result.requirements.find(({ scopeQualifier }) => scopeQualifier === "maximum_budget")?.status).toBe("confirmed");
  });

  it("keeps an agreed price above the stated ceiling unresolved", () => {
    const fixed = "The total budget is ₹42,000";
    const result = replay(`Build a retail site. ${fixed}. The budget must not exceed ₹40,000.`, extraction([
      decision("fixed-price", "budget", "Fixed budget", fixed),
    ]));
    expect(result.conflicts.some(({ explanation }) => explanation.includes("exceeds the explicit maximum"))).toBe(true);
    expect(result.requirements.filter(({ category }) => category === "budget").every(({ status }) => status === "unclear")).toBe(true);
  });

  it("keeps supported vague timing unresolved and does not promote hypothetical or superseded scope", async () => {
    const output = extraction([decision("delivery", "timeline", "Delivery timing", "Deliver ASAP", { status: "unclear" })]);
    const snapshot = initialSnapshot(output, source("Deliver ASAP. We originally planned a public gallery. Do not include a public gallery. We might add booking if we get funding."));
    const audited = await auditSnapshot(snapshot, { extract: async () => output, audit: async () => ({
      decisions: [{ id: "decision-delivery", verdict: "supported", issue: "none", explanation: "ASAP is stated but no exact date is available.", evidence: [0] }],
    }) }, new AbortController().signal);
    const result = deriveAnalysis(audited);
    expect(result.requirements.find(({ key }) => key === "delivery")).toMatchObject({
      status: "unclear", semanticAudit: { verdict: "supported" },
    });
    expect(result.deliverables).toEqual([]);
  });

  it("recovers a specific omitted deadline without adding a checklist task", () => {
    const result = replay("Build a dashboard. Deliver by 15 January 2027.");
    expect(result.requirements.find(({ category }) => category === "timeline")).toMatchObject({
      status: "confirmed", evidence: [expect.objectContaining({ quote: "Deliver by 15 January 2027" })],
    });
    expect(result.deliverables.map(({ description }) => description)).toEqual(["Build a dashboard"]);
  });

  it("recovers explicit clauses when extraction includes trailing punctuation", () => {
    const result = replay(inventory, extraction([
      decision("cap", "budget", "Project budget", "The budget must not exceed ₹40,000.", { status: "unclear" }),
      decision("view", "features", "Low-stock view", "A colour-coded low-stock view is optional.", { intent: "required" }),
      decision("payments", "integrations", "Payment integration", "Do not include online payments.", { intent: "required" }),
    ]));
    expect(result.requirements.find(({ key }) => key === "cap")).toMatchObject({ status: "confirmed", scopeQualifier: "maximum_budget" });
    expect(result.requirements.find(({ key }) => key === "view")).toMatchObject({ status: "confirmed", intent: "optional" });
    expect(result.requirements.find(({ key }) => key === "payments")).toMatchObject({ status: "confirmed", intent: "excluded" });
  });

  it("does not let a shortened quote discard a concrete trigger", () => {
    const result = replay(inventory, extraction([decision("notify", "features", "Notify the manager", "Notify the manager")]));
    expect(result.requirements.find(({ key }) => key === "notify")).toMatchObject({
      scopeQualifier: "conditional", status: "confirmed",
      evidence: [expect.objectContaining({ quote: "Notify the manager only when stock falls below 10 units" })],
    });
  });
});
