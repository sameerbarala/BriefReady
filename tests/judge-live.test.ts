import { appendFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { createApi } from "../lib/server/api";
import { groqProvider } from "../lib/server/provider";
import { judgeCases } from "./judge-cases";
import { evaluateJudgeCase } from "./judge-eval";

const reportPath = process.env.BRIEFREADY_JUDGE_LIVE_REPORT;
const selected = process.env.BRIEFREADY_JUDGE_CASES?.split(",") ??
  ["museum-site", "field-recorder", "water-metrics", "instruction-in-data"];
const request = (body: object) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

describe.runIf(Boolean(reportPath))("independent Groq audit (opt-in, synthetic only)", () => {
  it("records production pipeline responses, tokens, latency and retry attempts", async () => {
    const key = process.env.GROQ_API_KEY?.trim();
    expect(Boolean(key), "configured Groq credentials").toBe(true);
    const report = (item: object) => appendFileSync(reportPath!, JSON.stringify(item) + "\n");
    let id = "";
    let operation = "";
    let remainingTokens: number | undefined;
    let resetTokens: number | undefined;
    const transport: typeof fetch = async (url, init) => {
      const started = performance.now();
      const body = JSON.parse(String(init?.body));
      try {
        const response = await fetch(url, init);
        const content = await response.clone().json().catch(() => null);
        const remaining = response.headers.get("x-ratelimit-remaining-tokens");
        const reset = response.headers.get("x-ratelimit-reset-tokens")?.match(/^(\d+(?:\.\d+)?)s$/);
        remainingTokens = remaining !== null ? Number(remaining) : undefined;
        resetTokens = reset ? Number(reset[1]) * 1000 : undefined;
        report({ id, operation, upstream: response.status, ms: Math.round(performance.now() - started),
          strict: body.response_format.json_schema.strict, systemChars: body.messages[0].content.length,
          userChars: body.messages[1].content.length, completionBudget: body.max_completion_tokens,
          usage: content?.usage, extraction: content?.choices?.[0]?.message?.content, errorCode: content?.error?.code,
          remainingTokens, retryAfter: response.headers.get("retry-after") });
        return response;
      } catch (error) {
        report({ id, operation, transportError: error instanceof Error ? error.name : "unknown", ms: Math.round(performance.now() - started) });
        throw error;
      }
    };
    const api = createApi({ guard: () => {}, secret: () => "synthetic-audit-state",
      provider: () => groqProvider(key!, "openai/gpt-oss-120b", transport) });
    let responded = 0;
    for (const scenario of judgeCases.filter(({ id }) => selected.includes(id))) {
      id = scenario.id;
      async function send(endpoint: "analyse" | "clarify", body: object) {
        operation = endpoint;
        const wait = resetTokens;
        if (remainingTokens !== undefined && remainingTokens < 4100 && wait) {
          await new Promise((resolve) => setTimeout(resolve, wait + 750));
        }
        const started = performance.now();
        const response = await api[endpoint](request(body));
        const payload = await response.json();
        const { state, ...result } = payload;
        void state;
        report({ id, operation, status: response.status, ms: Math.round(performance.now() - started), result,
          ...(endpoint === "analyse" && response.ok && { metrics: evaluateJudgeCase(scenario, result as AnalysisResult) }) });
        responded++;
        return { response, payload };
      }
      const { response, payload } = await send("analyse", { request: scenario.source });
      if ([429, 503].includes(response.status) || payload.error?.code === "provider_network") break;
      if (!response.ok || !scenario.reply) continue;
      const result = analysisSchema.parse(payload);
      const question = result.questions.find(({ status, text, requirementId }) => status === "open" &&
        result.requirements.some(({ id, category }) => id === requirementId && category === "timeline") &&
        scenario.reply!.question.test(text));
      if (question) {
        const clarification = await send("clarify", { state: result.state, questionId: question.id, answer: scenario.reply.text });
        if ([429, 503].includes(clarification.response.status)) break;
      }
    }
    expect(responded).toBeGreaterThan(0);
  }, 260_000);
});
