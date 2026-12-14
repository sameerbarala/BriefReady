import { describe, expect, it } from "vitest";
import { applyClarification, deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { inspectDependencies } from "../lib/dependency-graph";
import { deliverableLabel } from "../lib/decisions";
import type { Source } from "../lib/models";
import { createApi } from "../lib/server/api";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction, quote } from "./fixtures";
import { travel91, travel91Extraction } from "./master91-fixture";

const original = (text: string): Source => ({ id: "request", kind: "request", questionId: null, text });

describe("Master Prompt 9.1 scope and checklist", () => {
  it("preserves both travel conflicts while filing future scope and quality evidence correctly", async () => {
    const api = createApi({ secret: () => "fictional-travel-91", guard: () => {},
      provider: () => ({ extract: async () => travel91Extraction, audit: auditSupported }) });
    const response = await api.analyse(new Request("http://localhost/api/analyse", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: travel91 }),
    }));
    expect(response.status).toBe(200);
    const result = await response.json() as ReturnType<typeof deriveAnalysis>;
    expect(result.readiness).toMatchObject({ confirmed: 8, unclear: 2, missing: 6 });
    expect(result.conflicts).toHaveLength(2);
    const future = result.requirements.find(({ key }) => key === "loyalty")!;
    expect(future).toMatchObject({ status: "confirmed", intent: "future", semanticAudit: { verdict: "supported" } });
    const [span] = future.evidence;
    expect(travel91.slice(span.start, span.end)).toBe(span.quote);
    expect(result.questions.some(({ requirementId }) => requirementId === future.id)).toBe(false);
    expect(result.risks.some(({ requirementIds }) => requirementIds.includes(future.id))).toBe(false);
    expect(result.deliverables.filter(({ qualityCheck }) => qualityCheck)).toEqual([
      expect.objectContaining({ id: "deliverable-responsive", description: "The website must be mobile responsive" }),
    ]);
    expect(result.deliverables).toHaveLength(4);
    expect(result.brief.markdown).toContain("- [ ] Implement destination gallery");
    expect(result.brief.markdown).toContain("- [ ] Implement booking enquiry form");
    expect(result.brief.markdown).toContain("## Future scope");
    expect(result.brief.markdown).not.toContain("Maximum");
  });

  it("keeps explicit deferral out of readiness while preserving conditional work and deadlines", () => {
    const base = "Build an inventory app. Notify the manager only when stock falls below 10 units. The final delivery date is 25 January 2027. The report layout may need changes.";
    const deferred = " Barcode scanning may be added next year. Gift receipts are optional.";
    const rows = extraction([]);
    const without = deriveAnalysis(initialSnapshot(rows, original(base)));
    const result = deriveAnalysis(initialSnapshot(rows, original(base + deferred)));
    expect(result.readiness.percentage).toBe(without.readiness.percentage);
    expect(result.requirements.find(({ description }) => /barcode/i.test(description))).toMatchObject({ status: "confirmed", intent: "future" });
    expect(result.requirements.find(({ description }) => /gift receipt/i.test(description))).toMatchObject({ status: "confirmed", intent: "optional" });
    expect(result.requirements.find(({ description }) => /report layout/i.test(description))).toMatchObject({ status: "unclear" });
    expect(result.requirements.find(({ description }) => /25 January/.test(description))).toMatchObject({ status: "confirmed", category: "timeline", intent: "required" });
    expect(result.deliverables.some(({ description }) => description.includes("only when stock falls below 10 units"))).toBe(true);
    expect(inspectDependencies(result.dependencies)?.graph.nodes.some(({ label }) => /barcode|gift receipt/i.test(label))).toBe(false);
  });

  it("recovers a sourced deferred clause under the original key when extraction called it missing", () => {
    const text = "A loyalty programme may be added next year";
    const result = deriveAnalysis(initialSnapshot(extraction([
      decision("loyalty", "features", "Loyalty", text, { status: "missing", intent: "undecided" }),
    ]), original(`Build a website. ${text}.`)));
    expect(result.requirements.filter(({ description }) => /loyalty/i.test(description))).toEqual([
      expect.objectContaining({ key: "loyalty", status: "confirmed", intent: "future" }),
    ]);
  });

  it("does not promote a possible feature hidden behind a condition", () => {
    const snapshot = initialSnapshot(extraction([
      decision("portal", "features", "Supplier portal", "a supplier portal may be added next year",
        { intent: "future", status: "unclear" }),
    ]), original("Build an order management app. If the supplier agrees, a supplier portal may be added next year."));
    expect(snapshot.requirements.find(({ key }) => key === "portal")).toMatchObject({ status: "unclear" });
    expect(deriveAnalysis(snapshot).questions.some(({ requirementId }) => requirementId === "decision-portal")).toBe(true);
  });

  it("keeps current dependency questions open when an optional alternative mentions the same facet", () => {
    const request = "Build a website. Include a contact form. A separate contact form submission inbox is optional.";
    const result = deriveAnalysis(initialSnapshot(extraction([]), original(request)));
    const destination = result.requirements.find(({ key }) => key === "coverage-enquiry-form-recipient");
    expect(destination).toMatchObject({ status: "missing" });
    expect(result.questions.some(({ requirementId }) => requirementId === destination?.id)).toBe(true);
  });

  it("keeps contradictory current and deferred commitments open", () => {
    const result = deriveAnalysis(initialSnapshot(extraction([]),
      original("Build an inventory app. A loyalty programme may be added next year. Include a loyalty programme in the first release.")));
    const conflict = result.conflicts.find(({ evidence }) => evidence.some(({ quote }) => /next year/.test(quote)));
    expect(conflict?.evidence).toHaveLength(2);
    expect(result.deliverables.some(({ description }) => /loyalty/.test(description))).toBe(false);
    expect(result.questions.some(({ requirementId }) => conflict?.requirementIds.includes(requirementId))).toBe(true);
  });

  it("uses an explicit later approval for the same decision and retains its deferred evidence", () => {
    const before = initialSnapshot(extraction([
      decision("loyalty", "features", "Loyalty programme", "A loyalty programme may be added next year", { intent: "future" }),
    ]), original("Build an inventory app. A loyalty programme may be added next year."));
    const question = deriveAnalysis(before).questions[0];
    const text = "Include the loyalty programme in this release";
    const after = applyClarification(before, extraction([
      decision("loyalty", "features", "Loyalty programme", null, { intent: "required", status: "confirmed", evidence: [quote(text, "answer-1")] }),
    ]), { id: "answer-1", kind: "clarification", questionId: question.id, text }, question);
    const result = deriveAnalysis(after);
    expect(result.requirements.find(({ key }) => key === "loyalty")).toMatchObject({
      id: "decision-loyalty", status: "confirmed", intent: "required", currentEvidenceCount: 1,
      evidence: [expect.objectContaining({ quote: text }), expect.objectContaining({ quote: "A loyalty programme may be added next year" })],
    });
    expect(result.deliverables.find(({ requirementId }) => requirementId === "decision-loyalty")?.evidence).toHaveLength(1);
    expect(result.conflicts).toHaveLength(0);
    expect(deliverableLabel("and support offline sync only when connected")).toBe("Support offline sync only when connected");
  });
});
