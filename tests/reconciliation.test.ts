import { expect, it } from "vitest";
import { inspectDependencies } from "../lib/dependency-graph";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { createApi } from "../lib/server/api";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction, quote } from "./fixtures";
import { travelExtraction, travelFieldPatch, travelFields, travelRequest, travelRouting, travelRoutingPatch } from "./reconciliation-fixtures";

const incoming = (body: object) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
async function parse(response: Response) {
  const body = await response.json();
  expect(response.status, JSON.stringify(body.error)).toBe(200);
  return analysisSchema.parse(body);
}
const report = (result: AnalysisResult) => inspectDependencies(result.dependencies)!;
const status = (result: AnalysisResult, concept: string) =>
  report(result).activities.find(({ node }) => node.id === `activity:${concept}`)?.status;

it("reconciles the travel form destination across both clarifications and all derived outputs", async () => {
  const outputs = [travelExtraction, travelFieldPatch, travelRoutingPatch];
  const api = createApi({ secret: () => "test-reconciliation", guard: () => {},
    provider: () => ({ extract: async () => outputs.shift()!, audit: auditSupported }) });
  const initial = await parse(await api.analyse(incoming({ request: travelRequest })));
  const fields = initial.questions.find(({ requirementId }) => requirementId === "decision-booking-form-fields")!;
  const destination = initial.questions.find(({ id }) => id === "question-coverage-enquiry-form-recipient")!;
  const alias = initial.questions.find(({ id }) => id === "question-booking-submission-destination")!;
  expect([destination.status, alias.status]).toEqual(["open", "open"]);
  const first = await parse(await api.clarify(incoming({ state: initial.state, questionId: fields.id, answer: travelFields })));
  expect(status(first, "form-interface")).toBe("ready");
  expect(status(first, "form-submission")).toBe("blocked");
  expect(status(first, "form-integration-test")).toBe("blocked");
  const second = await parse(await api.clarify(incoming({ state: first.state, questionId: destination.id, answer: travelRouting })));
  expect(second.clarifications.at(-1)?.outcome).toBe("resolved");
  expect(second.requirements.find(({ id }) => id === destination.requirementId)).toMatchObject({
    status: "confirmed", semanticAudit: { verdict: "supported" }, evidence: [expect.objectContaining({ sourceId: "answer-2", quote: travelRouting })],
  });
  expect(second.requirements.some(({ id }) => id === alias.requirementId)).toBe(false);
  expect(second.questions.filter(({ id }) => id === alias.id || id === destination.id).map(({ status }) => status)).toEqual(["resolved", "resolved"]);
  expect(second.risks.some(({ requirementIds }) => requirementIds.includes(alias.requirementId))).toBe(false);
  expect(second.readiness.missing).toBeLessThan(first.readiness.missing);
  expect(second.readiness.percentage).toBeGreaterThan(first.readiness.percentage);
  expect(status(second, "form-submission")).toBe("ready");
  expect(status(second, "form-integration-test")).toBe("ready");
  expect(status(second, "site-structure")).toBe("blocked");
  expect(status(second, "gallery-layout")).toBe(status(initial, "gallery-layout"));
  expect(second.brief.markdown).toContain(travelRouting);
  expect(second.brief.markdown).toContain("Build form submission · Ready");
  expect(second.brief.markdown).not.toContain("Destination for booking form submissions");
  expect(second.requirements.some(({ status, question }) => status !== "confirmed" && /gallery.+after launch/i.test(question)
    && !/supply|provide/i.test(question))).toBe(true);
  const repeated = await api.clarify(incoming({ state: second.state, questionId: alias.id, answer: travelRouting }));
  expect(repeated.status).toBe(409);
  expect(outputs).toHaveLength(0);
});

it.each(["unsupported", "not_verified", "partial"] as const)("preserves a stale alias as unresolved when the new claim is %s", async (verdict) => {
  const outputs = [travelExtraction, travelFieldPatch, travelRoutingPatch];
  const api = createApi({ secret: () => "audit-reconciliation", guard: () => {}, provider: () => ({
    extract: async () => outputs.shift()!,
    audit: async (messages) => {
      const audit = await auditSupported(messages);
      return { decisions: audit.decisions.map((row) => row.id === "decision-coverage-enquiry-form-recipient"
        ? { ...row, verdict, issue: "insufficient_evidence" } : row) };
    },
  }) });
  const initial = await parse(await api.analyse(incoming({ request: travelRequest })));
  const first = await parse(await api.clarify(incoming({ state: initial.state, questionId: "question-booking-form-fields", answer: travelFields })));
  const second = await parse(await api.clarify(incoming({ state: first.state, questionId: "question-coverage-enquiry-form-recipient", answer: travelRouting })));
  expect(second.questions.find(({ id }) => id === "question-booking-submission-destination")?.status).toBe("open");
  expect(status(second, "form-submission")).toBe("blocked");
  expect(status(second, "form-integration-test")).toBe("blocked");
});

it.each(["coverage-enquiry-form-recipient", "booking-submission-destination"])(
  "reconciles both questions when the provider uses the existing key %s", async (key) => {
  const routed = travelRoutingPatch.decisions[0];
  const outputs = [travelExtraction, travelFieldPatch, {
    ...travelRoutingPatch, decisions: [{ ...routed, key }],
  }];
  const api = createApi({ secret: () => "targeted-reconciliation", guard: () => {},
    provider: () => ({ extract: async () => outputs.shift()!, audit: auditSupported }) });
  const initial = await parse(await api.analyse(incoming({ request: travelRequest })));
  const first = await parse(await api.clarify(incoming({ state: initial.state, questionId: "question-booking-form-fields", answer: travelFields })));
  const second = await parse(await api.clarify(incoming({ state: first.state, questionId: "question-coverage-enquiry-form-recipient", answer: travelRouting })));
  expect(second.clarifications.at(-1)?.outcome).toBe("resolved");
  expect(second.requirements.some(({ id }) => id === "decision-booking-submission-destination")).toBe(false);
  expect(status(second, "form-submission")).toBe("ready");
});

it.each([true, false])("reconciles an explicitly undecided gateway with extractable provider patch %s", async (extracted) => {
  const request = "Build an online store with online payments. The payment gateway has not been selected. We accept Visa cards only.";
  const answer = "Use Stripe to process online card payments.";
  const rows = [
    decision("online-store", "deliverables", "Online store", "online store"),
    decision("payments", "features", "Online payments", "online payments"),
    decision("gateway", "integrations", "Select a payment gateway", null, { intent: "future", question: "Which payment gateway?" }),
    decision("processor", "features", "Payment processor", null, { question: "Which payment processor should handle transactions?" }),
    decision("visa-only", "constraints", "Accept Visa cards only", "We accept Visa cards only"),
  ];
  const patch = extraction([decision("stripe-provider", "features", "Stripe payment provider", null, {
    status: "confirmed", intent: "required", evidence: [quote(answer, "answer-1")],
  })]);
  const outputs = [extraction(rows), extracted ? patch : extraction([], { isProjectRequest: false })];
  const api = createApi({ secret: () => "store-reconciliation", guard: () => {}, provider: () => ({
    extract: async () => outputs.shift()!,
    audit: async (messages) => {
      const { decisions } = JSON.parse(messages[1].content);
      const gateway = decisions.find(({ id }: { id: string }) => id === "decision-gateway");
      if (gateway?.evidence[0]?.sourceId === "answer-1") {
        expect(gateway.currentEvidenceCount).toBe(1);
        expect(gateway.evidence.map(({ sourceId }: { sourceId: string }) => sourceId)).toEqual(["answer-1", "request"]);
        expect(gateway.rendered).toBe(answer);
      }
      return auditSupported(messages);
    },
  }) });
  const first = await parse(await api.analyse(incoming({ request })));
  expect(first.requirements.find(({ id }) => id === "decision-gateway")).toMatchObject({ status: "unclear", intent: "undecided" });
  expect(status(first, "payment-integration")).toBe("blocked");
  const final = await parse(await api.clarify(incoming({ state: first.state, questionId: "question-gateway", answer })));
  expect(final.requirements.find(({ id }) => id === "decision-gateway")?.status).toBe("confirmed");
  expect(final.requirements.find(({ id }) => id === "decision-visa-only")?.status).toBe("confirmed");
  expect(final.requirements.some(({ id }) => id === "decision-processor")).toBe(false);
  expect(final.questions.find(({ id }) => id === "question-processor")?.status).toBe("resolved");
  expect(status(final, "payment-integration")).toBe("ready");
});
