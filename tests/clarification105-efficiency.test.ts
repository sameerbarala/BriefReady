import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { createApi } from "../lib/server/api";
import { auditSupported } from "./dependency-fixtures";
import { decision, extraction, quote } from "./fixtures";
import { adminCorrection, disputedExtraction, disputedInventory, channelCorrection, planningPatch, recipientCorrection, thresholdCorrection } from "./clarification105-fixture";

const post = (body: unknown) => new Request("http://localhost/api", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

it("measures equivalent mocked clarification operations without calling a provider", async () => {
  const cases = [
    { label: "initial", target: /unused/, answer: "", patches: [] },
    { label: "budget", target: /budget/i, answer: "60000", patches: [] },
    { label: "permission", target: /delete products|who should be allowed/i, answer: adminCorrection, patches: [] },
    { label: "missing threshold", target: /stock level/i, answer: thresholdCorrection,
      patches: [planningPatch("coverage-stock-threshold", "Stock falls below 10 units", thresholdCorrection)] },
    { label: "explicit budget selection", target: /budget/i, answer: "Use ₹60,000.", patches: [] },
    { label: "missing recipients", target: /which users should receive/i, answer: recipientCorrection,
      patches: [planningPatch("coverage-alert-recipients", "Low-stock alert recipients", recipientCorrection)] },
    { label: "missing channel", target: /how should low-stock alerts/i, answer: channelCorrection,
      patches: [planningPatch("coverage-alert-channel", "Low-stock alert delivery channel", channelCorrection)] },
    { label: "multiple changes", target: /stock level/i, answer: "Use 10 units for low-stock alerts. Include CSV export.",
      patches: [planningPatch("coverage-stock-threshold", "Low-stock threshold", "Use 10 units for low-stock alerts"),
        decision("csv-export", "features", "Include CSV export", null,
          { status: "confirmed", intent: "required", evidence: [quote("Include CSV export", "answer-1")] })] },
    { label: "ambiguous", target: /stock level/i, answer: "Still to be decided.", patches: [] },
    { label: "broader review", target: /stock level/i, answer: "Replace alert emails with a dashboard for receiving staff. Exclude routine alerts. Add weekly stock reports.",
      patches: [decision("weekly-reports", "features", "Add weekly stock reports", null,
        { status: "confirmed", intent: "required", evidence: [quote("Add weekly stock reports", "answer-1")] })] },
  ];
  const report = [];
  for (const scenario of cases) {
    const events: { kind: string; bytes: number; chars: number; prior: number; ids: string[] }[] = [];
    const capture = (kind: string, messages: readonly { content: string }[]) => {
      const serialized = JSON.stringify(messages);
      const data = JSON.parse(messages[1].content);
      events.push({ kind, bytes: Buffer.byteLength(serialized), chars: serialized.length,
        prior: data.clarificationContext?.prior.length ?? 0, ids: data.decisions?.map(({ id }: { id: string }) => id) ?? [] });
    };
    const api = createApi({ guard() {}, secret: () => "mock-benchmark", provider: () => ({
      extract: async (messages, _signal, operation) => {
        capture("extraction", messages);
        return operation === "clarify" ? extraction(scenario.patches) : disputedExtraction;
      },
      audit: async (messages) => { capture("audit", messages); return auditSupported(messages); },
    }) });
    const initial = analysisSchema.parse(await (await api.analyse(post({ request: disputedInventory }))).json());
    let final: AnalysisResult = initial;
    if (scenario.answer) {
      events.length = 0;
      const question = initial.questions.find(({ status, text }) => status === "open" && scenario.target.test(text))!;
      final = analysisSchema.parse(await (await api.clarify(post({
        questionId: question.id, state: initial.state, answer: scenario.answer,
      }))).json());
    }
    const audited = new Set(events.flatMap(({ ids }) => ids));
    report.push({ scenario: scenario.label, extraction: events.filter(({ kind }) => kind === "extraction").length,
      audit: events.filter(({ kind }) => kind === "audit").length,
      extractionBytes: events.filter(({ kind }) => kind === "extraction").reduce((total, { bytes }) => total + bytes, 0),
      auditBytes: events.filter(({ kind }) => kind === "audit").reduce((total, { bytes }) => total + bytes, 0),
      bytes: events.reduce((total, { bytes }) => total + bytes, 0),
      chars: events.reduce((total, { chars }) => total + chars, 0),
      prior: events.reduce((total, { prior }) => total + prior, 0), claims: audited.size,
      preserved: scenario.answer ? initial.requirements.filter(({ id, semanticAudit }) => semanticAudit?.verdict === "supported" &&
        !audited.has(id) && final.requirements.some((row) => row.id === id && JSON.stringify(row.semanticAudit) === JSON.stringify(semanticAudit))).length : 0,
      outcome: final.clarifications.at(-1)?.outcome ?? "initial",
      readinessBefore: initial.readiness.percentage, readinessAfter: final.readiness.percentage,
      changed: final.requirements.filter((row) => JSON.stringify(row) !== JSON.stringify(initial.requirements.find(({ id }) => id === row.id))).map(({ id }) => id),
      retired: initial.requirements.filter(({ id }) => !final.requirements.some((row) => row.id === id)).map(({ id }) => id),
    });
  }
  if (process.env.BRIEFREADY_MOCK_REPORT) writeFileSync(process.env.BRIEFREADY_MOCK_REPORT, JSON.stringify(report, null, 2));
  expect(report).toHaveLength(10);
  expect(report.every(({ extraction, audit }) => extraction <= 2 && audit <= 1)).toBe(true);
});
