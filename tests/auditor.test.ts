import { describe, expect, it, vi } from "vitest";
import { initialSnapshot } from "../lib/analysis";
import { shopExtraction, shopRequest } from "./clarification-fixtures";
import { analysisSchema } from "../lib/models";
import { createApi } from "../lib/server/api";
import { AppError } from "../lib/server/errors";
import { auditSnapshot, type AuditMessages } from "../lib/server/semantic-audit";
import { sealState } from "../lib/server/state";
import { auditCases } from "./audit-cases";
import { decision, extraction, demoRequest, launchAnswer, launchExtraction, websiteExtraction } from "./fixtures";

const secret = "fixture-signing-secret";
const request = (body: unknown) => new Request("http://briefready.test", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const source = { id: "request", kind: "request", text: demoRequest, questionId: null } as const;
const snapshot = () => initialSnapshot(websiteExtraction, source);
const parsed = async (response: Response) => analysisSchema.parse(await response.json());

function verdicts(messages: AuditMessages, rejectId?: string) {
  const { decisions } = JSON.parse(messages[1].content) as { decisions: { id: string }[] };
  return { decisions: decisions.map(({ id }) => id === rejectId ? {
    id, verdict: "unsupported", issue: "unrelated_evidence", explanation: "The quotation describes a different task.", evidence: [0],
  } : { id, verdict: "supported", issue: "none", explanation: "The source supports the claim.", evidence: [0] }) };
}

describe("semantic evidence audit", () => {
  it("has distinct fixture pairs and independent held-out labels", () => {
    const heldOut = auditCases.filter(({ split }) => split === "held-out").flatMap(({ pairs }) => pairs);
    expect(heldOut).toHaveLength(31);
    expect(new Set(heldOut.map(([, claim]) => claim)).size).toBe(heldOut.length);
    expect(heldOut.filter(([, , label]) => label === "unsupported")).toHaveLength(13);
  });

  it("batches final claims, preserves evidence and removes rejected scope from derived output", async () => {
    const id = "decision-contact-form";
    const audit = vi.fn(async (messages: AuditMessages) => verdicts(messages, id));
    const api = createApi({ guard: () => {}, secret: () => secret, provider: () => ({ extract: async () => websiteExtraction, audit }) });
    const result = await parsed(await api.analyse(request({ request: demoRequest })));
    expect(audit).toHaveBeenCalledTimes(1);
    const row = result.requirements.find((item) => item.id === id);
    expect(row).toMatchObject({ status: "unclear", semanticAudit: { verdict: "unsupported", evidenceIndices: [0] } });
    expect(row?.evidence).toEqual(snapshot().requirements.find((item) => item.id === id)?.evidence);
    expect(result.deliverables.map(({ requirementId }) => requirementId)).not.toContain(id);
    expect(result.questions.map(({ requirementId }) => requirementId)).not.toContain(id);
    expect(result.questions.some(({ text }) => /enquiry form/i.test(text))).toBe(false);
    expect(result.brief.markdown.split("## Deliverables")[1].split("## Features")[0]).not.toContain("contact form");
    expect(result.readiness.confirmed).toBeLessThan(2);
    expect(result.risks.find(({ requirementIds }) => requirementIds.includes(id))?.explanation).toBe("The quotation describes a different task.");
    expect(result.requirements.filter(({ status }) => status === "missing").every(({ semanticAudit }) => !semanticAudit)).toBe(true);
  });

  it.each(["unknown", "duplicate", "bad-reference", "missing", "invalid-schema", "contradictory"] as const)(
    "handles %s provider output without reporting the affected claim as supported", async (failure) => {
      const id = snapshot().requirements.find(({ evidence }) => evidence.length)!.id;
      const result = await auditSnapshot(snapshot(), { extract: async () => websiteExtraction, audit: async (messages) => {
        const { decisions } = verdicts(messages);
        const row = decisions.find((item) => item.id === id)!;
        const rest = decisions.filter((item) => item.id !== id);
        switch (failure) {
          case "unknown": return { decisions: [...rest, { ...row, id: "invented" }] };
          case "duplicate": return { decisions: [...rest, row, row] };
          case "bad-reference": return { decisions: [...rest, { ...row, evidence: [999] }] };
          case "missing": return { decisions: rest };
          case "invalid-schema": return { decisions: [...rest, { ...row, verdict: "certain" }] };
          case "contradictory": return { decisions: [...rest, { ...row, issue: "negation" }] };
        }
      } }, new AbortController().signal);
      expect(result.requirements.find((item) => item.id === id)?.semanticAudit?.verdict).toBe("not_verified");
    },
  );

  it("suggests exact source wording for a deterministic numerical mismatch", async () => {
    const text = "Send 3 numbered reports.";
    const output = extraction([decision("reports", "deliverables", "Send 5 numbered reports", "Send 3 numbered reports")]);
    const input = initialSnapshot(output, { ...source, text });
    const audit = vi.fn(async (messages: AuditMessages) => verdicts(messages));
    const result = await auditSnapshot(input, { extract: async () => output, audit }, new AbortController().signal);
    expect(result.requirements.find(({ key }) => key === "reports")?.semanticAudit).toMatchObject({
      availability: "deterministic", issue: "quantity", verdict: "unsupported", suggestedEvidenceIndex: 0,
    });
  });

  it("keeps exact-offset failures outside the model batch", async () => {
    const input = snapshot();
    const row = input.requirements.find(({ evidence }) => evidence.length)!;
    row.evidence[0].start += 1;
    const audit = vi.fn(async (messages: AuditMessages) => verdicts(messages));
    const result = await auditSnapshot(input, { extract: async () => websiteExtraction, audit }, new AbortController().signal);
    expect(audit.mock.calls[0][0][1].content).not.toContain(row.id);
    expect(result.requirements.find(({ id }) => id === row.id)?.semanticAudit).toMatchObject({
      availability: "deterministic", issue: "invalid_evidence", verdict: "not_verified",
    });
  });

  it("preserves the draft on a provider rate limit without exposing raw errors", async () => {
    const audit = vi.fn(async () => { throw new AppError("provider_rate_limit", 429, "PRIVATE", true, 529); });
    const api = createApi({ guard: () => {}, secret: () => secret, provider: () => ({ extract: async () => websiteExtraction, audit }) });
    const response = await api.analyse(request({ request: demoRequest }));
    expect(response.status).toBe(200);
    expect(response.headers.get("retry-after")).toBe("529");
    const body = await response.text();
    expect(body).not.toContain("PRIVATE");
    const result = analysisSchema.parse(JSON.parse(body));
    expect(result.requirements.some(({ semanticAudit }) => semanticAudit?.verdict === "not_verified")).toBe(true);
    expect(result.brief.markdown).toContain("could not be semantically verified");
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("returns promptly when cancellation interrupts an uncooperative audit adapter", async () => {
    const abort = new AbortController();
    const result = await auditSnapshot(snapshot(), {
      extract: async () => websiteExtraction,
      audit: () => {
        queueMicrotask(() => abort.abort());
        return new Promise(() => {});
      },
    }, abort.signal);
    expect(result.requirements.some(({ semanticAudit }) => semanticAudit?.explanation.includes("cancelled"))).toBe(true);
  });

  it("keeps a previous rejection when unchanged wording cannot be rechecked", async () => {
    const prior = await auditSnapshot(snapshot(), { extract: async () => websiteExtraction,
      audit: async (messages) => verdicts(messages, "decision-contact-form") }, new AbortController().signal);
    const result = await auditSnapshot(prior, { extract: async () => websiteExtraction,
      audit: async () => { throw new Error("Unavailable"); } }, new AbortController().signal, prior);
    expect(result.requirements.find(({ key }) => key === "contact-form")?.semanticAudit).toMatchObject({
      verdict: "unsupported", availability: "unavailable",
    });
  });

  it("records an answer for evidence review when its reconciled claim receives partial support", async () => {
    const audit = async (messages: AuditMessages) => ({ decisions: verdicts(messages).decisions.map((row) =>
      row.id === "decision-deadline-date" ? { ...row, verdict: "partial", issue: "condition", explanation: "The deadline has an omitted condition." } : row) });
    const api = createApi({ guard: () => {}, secret: () => secret, provider: () => ({ extract: async () => launchExtraction, audit }) });
    const result = await parsed(await api.clarify(request({ state: sealState(snapshot(), secret),
      answer: launchAnswer, questionId: "question-deadline-date" })));
    expect(result.clarifications[0].outcome).toBe("review");
    expect(result.requirements.find(({ key }) => key === "deadline-date")).toMatchObject({ status: "unclear" });
    expect(result.questions.map(({ id }) => id)).not.toContain("question-deadline-date");
  });

  it("applies a clarification to a legacy signature and audits the final claim using both sources", async () => {
    const audit = vi.fn(async (messages: AuditMessages) => verdicts(messages));
    const api = createApi({ guard: () => {}, secret: () => secret, provider: () => ({ extract: async () => launchExtraction, audit }) });
    const result = await parsed(await api.clarify(request({ state: sealState(snapshot(), secret),
      answer: launchAnswer, questionId: "question-deadline-date" })));
    expect(result.sources.map(({ text }) => text)).toEqual([demoRequest, launchAnswer]);
    expect(JSON.parse(audit.mock.calls[0][0][1].content).sources).toHaveLength(2);
    expect(result.requirements.find(({ key }) => key === "deadline-date")?.semanticAudit?.verdict).toBe("supported");
    expect(result.clarifications[0].outcome).toBe("resolved");
  });
});

it.each(["unchanged", "wording", "intent", "source", "free-form"] as const)(
  "checks audit reuse when the evidence context is %s", async (change) => {
    const base = initialSnapshot(shopExtraction, { ...source, text: shopRequest });
    const budget = base.requirements.find(({ category }) => category === "budget")!;
    const audited = vi.fn(async (messages: AuditMessages) => verdicts(messages));
    const provider = { extract: async () => shopExtraction, audit: audited };
    const signal = new AbortController().signal;
    const prior = await auditSnapshot(base, provider, signal);
    const retained = prior.requirements.find(({ semanticAudit, category }) =>
      category !== "budget" && semanticAudit?.verdict === "supported")!;
    expect(retained).toBeDefined();
    audited.mockClear();
    const text = change === "free-form" ? "60000. The earlier website scope is no longer approved." : "60000";
    const answerSource = { id: "answer-1", kind: "clarification" as const, questionId: `question-${budget.key}`, text };
    const result = await auditSnapshot({
      ...prior,
      sources: [...prior.sources.map((item) => change === "source" ? { ...item, text: item.text + " Other terms have changed." } : item), answerSource],
      clarifications: [{ ...answerSource, question: "What is the approved budget?", outcome: "resolved" }],
      requirements: prior.requirements.map((row) => row.id === retained.id
        ? { ...row, ...(change === "wording" && { description: row.description + " with additional options" }),
          ...(change === "intent" && { intent: "optional" as const }) } : row),
    }, provider, signal, prior);
    const included = audited.mock.calls.some(([messages]) =>
      JSON.parse(messages[1].content).decisions.some(({ id }: { id: string }) => id === retained.id));
    expect(included).toBe(change !== "unchanged");
    expect(result.requirements.find(({ id }) => id === retained.id)?.semanticAudit?.verdict).toBe("supported");
  },
);
