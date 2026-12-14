import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { z } from "zod";
import { inspectDependencies } from "../lib/dependency-graph";
import { analysisSchema, type AnalysisResult } from "../lib/models";
import { planningDecisionTopics } from "../lib/planning-coverage";
import { createApi } from "../lib/server/api";
import { geminiCompletion, geminiPayload } from "../lib/server/gemini";
import { configuredProvider } from "../lib/server/provider";
import { defaultGeminiModel, requireProviderConfig } from "../lib/server/provider-config";
import { validatedCompletion, type ResponseDiagnostics } from "../lib/server/provider-response";
import { adminCorrection } from "./clarification105-fixture";
import { inventory107 } from "./inventory107-fixture";

const smoke = process.env.BRIEFREADY_GEMINI_SMOKE === "1";

it.runIf(smoke)("smokes Gemini against one fictional project with at most six generation attempts", async () => {
  const env = { ...process.env, LLM_FALLBACK_ENABLED: "false" };
  const { model, key, id } = requireProviderConfig(env);
  if (id !== "gemini" || model !== defaultGeminiModel) throw new Error("Select Gemini 3.5 Flash-Lite before running this smoke.");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  let stopped = false;
  let attempts = 0;
  const started = performance.now();
  const counts: Record<string, number> = {};
  const transport: typeof fetch = async (input, init) => {
    if (stopped || attempts >= 6 || String(input) !== url) {
      stopped = true;
      throw new Error("Live generation stopped.");
    }
    const request = JSON.parse(String(init?.body));
    const schema = request.generationConfig.responseFormat.text.schema.properties;
    const stage = schema.probe ? "probe" : schema.title ? "extract" : schema.isProjectRequest ? "clarify" : "audit";
    counts[stage] = (counts[stage] ?? 0) + 1;
    attempts++;
    const stageStarted = performance.now();
    const response = await fetch(input, init);
    const data = await response.clone().json().catch(() => undefined);
    const metadata: ResponseDiagnostics = { stage: "completion" };
    try {
      geminiCompletion(data, metadata);
    } catch (error) {
      if ((error as { code?: string }).code === "provider_refusal") stopped = true;
    }
    if ([400, 401, 403, 404, 429].includes(response.status)) stopped = true;
    const usage = metadata.usage;
    const requestBytes = Buffer.byteLength(String(init?.body));
    console.info(JSON.stringify({ stage, attempt: attempts, status: response.status, requestBytes,
      estimatedInputTokens: Math.ceil(requestBytes / 3) + 128, latencyMs: Math.round(performance.now() - stageStarted),
      inputTokens: usage?.prompt_tokens, outputTokens: usage?.completion_tokens,
      thinkingTokens: usage?.completion_tokens_details?.reasoning_tokens,
    }));
    return response;
  };

  try {
    const schema = z.strictObject({ probe: z.literal("ready") });
    const minimal = await transport(url, {
      method: "POST", cache: "no-store", redirect: "error",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify(geminiPayload([{ role: "system", content: "Return JSON matching the schema." },
        { role: "user", content: "Set probe to ready." }], { type: "object", additionalProperties: false,
        properties: { probe: { type: "string", enum: ["ready"] } }, required: ["probe"] }, 256, model)),
    });
    if (stopped || !minimal.ok) throw new Error(`Gemini probe stopped with HTTP ${minimal.status}.`);
    await validatedCompletion(minimal, schema, { stage: "completion" }, geminiCompletion);

    const secret = randomBytes(32).toString("hex");
    const api = createApi({ guard() {}, secret: () => secret,
      provider: (correlationId) => configuredProvider(env, transport, correlationId) });
    const post = (data: unknown) => new Request("http://localhost/api", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
    const parse = async (response: Response) => {
      if (stopped || !response.ok) throw new Error(`Gemini smoke stopped at BriefReady HTTP ${response.status}.`);
      const result = analysisSchema.safeParse(await response.json());
      if (!result.success || result.data.readiness.pendingVerification) throw new Error("Gemini smoke requires a complete verified result.");
      return result.data;
    };

    let state = await parse(await api.analyse(post({ request: inventory107 })));
    const answer = async (predicate: (question: AnalysisResult["questions"][number]) => boolean, text: string) => {
      const question = state.questions.find((entry) => entry.status === "open" && predicate(entry));
      if (!question) throw new Error("A required smoke-test question is missing.");
      state = await parse(await api.clarify(post({ state: state.state, questionId: question.id, answer: text })));
      expect(state.questions.some(({ id, status }) => id === question.id && status === "resolved")).toBe(true);
    };

    expect(state.conflicts.length).toBe(3);
    const permission = state.conflicts.find(({ id }) => id.includes("permission"));
    expect(Boolean(permission)).toBe(true);
    for (const [term, intent] of [["barcode", "optional"], ["supplier", "future"], ["payments", "excluded"]] as const) {
      expect(state.requirements.some((row) => row.intent === intent && row.description.toLowerCase().includes(term) &&
        !state.deliverables.some(({ requirementId }) => requirementId === row.id))).toBe(true);
    }
    const initialAttempts = attempts;
    await answer(({ requirementId }) => Boolean(permission?.requirementIds.includes(requirementId)), adminCorrection);
    expect(state.conflicts.length).toBe(2);
    await answer(({ text }) => /₹80,000|budget/i.test(text), "Use ₹80,000.");
    await answer(({ text }) => /10 March 2027|delivery date/i.test(text), "Use 10 March 2027.");
    expect(state.conflicts.length).toBe(0);
    expect(attempts).toBe(initialAttempts);

    const threshold = state.requirements.find((row) => planningDecisionTopics(row).includes("stock-threshold"));
    await answer(({ requirementId }) => requirementId === threshold?.id, "Trigger when quantity falls below 10 units.");
    const alert = inspectDependencies(state.dependencies)?.activities.find(({ node }) => node.id === "activity:stock-alert");
    expect(alert?.status).toBe("blocked");
    expect(alert?.direct.length).toBeGreaterThanOrEqual(2);
    expect(counts.clarify ?? 0).toBe(0);
    expect(counts.audit).toBe(2);
  } finally {
    console.info(JSON.stringify({ type: "gemini-smoke", attempts, counts, stopped,
      latencyMs: Math.round(performance.now() - started) }));
  }
}, 90_000);
