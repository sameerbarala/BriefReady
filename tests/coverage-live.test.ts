import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { analysisSchema } from "../lib/models";
import { createApi } from "../lib/server/api";
import { configuredProvider } from "../lib/server/provider";
import { coverageCases } from "./coverage-cases";

const selection = process.env.BRIEFREADY_COVERAGE_LIVE;
it.runIf(Boolean(selection))("measures live extraction and final classifications for fictional requests", async () => {
  const scenario = coverageCases.find(({ id }) => id === selection);
  if (!scenario) throw new Error("Choose a labelled coverage scenario.");
  let calls = 0;
  const upstreamStatuses: number[] = [];
  const live = configuredProvider({ ...process.env, LLM_PROVIDER: "groq" }, async (...args) => {
    calls++;
    const response = await fetch(...args);
    upstreamStatuses.push(response.status);
    return response;
  });
  let extracted: { status: string; intent: string; quote: string }[] = [];
  const api = createApi({
    secret: () => "synthetic-coverage-smoke", guard: () => {}, provider: () => ({
      ...live,
      extract: async (...args) => {
        const output = await live.extract(...args);
        extracted = output.decisions.flatMap(({ status, intent, evidence }) => evidence.map(({ quote }) => ({ status, intent, quote })));
        return output;
      },
    }),
  });
  const start = performance.now();
  const response = await api.analyse(new Request("http://localhost/api/analyse", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: scenario.raw }),
  }));
  const payload: unknown = await response.json();
  const parsed = analysisSchema.safeParse(payload);
  const report = {
    id: scenario.id, http: response.status, calls, elapsedMs: Math.round(performance.now() - start),
    upstreamStatuses, extracted,
    ...(parsed.success ? {
      readiness: parsed.data.readiness, coverage: scenario.statements.map(([quote, expectedIntent]) => ({
        quote, expectedIntent,
        rows: parsed.data.requirements.filter(({ evidence }) => evidence.some((span) =>
          span.quote.toLowerCase().includes(quote.toLowerCase()))).map(({ status, intent, semanticAudit, scopeQualifier }) =>
          ({ status, intent, verdict: semanticAudit?.verdict, qualifier: scopeQualifier })),
      })),
      checklist: parsed.data.deliverables.map(({ description }) => description),
      questions: parsed.data.questions.map(({ text, status }) => ({ text, status })),
      brief: parsed.data.brief.markdown,
    } : { failure: payload }),
  };
  if (process.env.BRIEFREADY_COVERAGE_REPORT) writeFileSync(process.env.BRIEFREADY_COVERAGE_REPORT, JSON.stringify(report, null, 2));
  console.info(JSON.stringify(report, null, 2));
  expect(parsed.success).toBe(true);
  for (const { quote, expectedIntent, rows } of ("coverage" in report ? report.coverage : [])) {
    expect(rows, quote).toContainEqual(expect.objectContaining({
      status: "confirmed", intent: expectedIntent, verdict: "supported",
    }));
  }
}, 60_000);
