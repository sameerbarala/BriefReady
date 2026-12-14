import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { quotaFailure, rateLimits } from "./provider-diagnostics";
import { clarificationPatchSchema, extractionSchema, type Extraction } from "../models";
import { auditResponseSchema, type AuditMessages } from "./semantic-audit";
import { AppError } from "./errors";
import { InvalidModelResponse, validatedCompletion, type ResponseDiagnostics } from "./provider-response";
import { fallbackProviderConfig, requireProviderConfig, type ProviderEnvironment, type ProviderId } from "./provider-config";
import { geminiCompletion, geminiPayload, geminiWireSchema } from "./gemini";
import { geminiRequestShape, readGeminiError } from "./gemini-diagnostics";
import { LocalQuota, localQuotaPolicy } from "./provider-quota";
import type { extractionMessages } from "./prompt";

type Messages = ReturnType<typeof extractionMessages>;
type Operation = "analyse" | "clarify";
export interface ModelProvider {
  fallback?: ModelProvider;
  crossProviderFallback?: ModelProvider;
  onFallback?: () => void;
  audit?(messages: AuditMessages, signal: AbortSignal, retryCount?: number): Promise<unknown>;
  extract(messages: Messages, signal: AbortSignal, operation?: Operation, bestEffort?: boolean, retryCount?: number): Promise<Extraction>;
}

const tokenLimit = () => new AppError("provider_token_limit", 422, "This analysis exceeded the provider’s token limit. Shorten the request or start a focused brief.");
function wireSchema(schema: z.ZodType, provider: ProviderId) {
  const result = z.toJSONSchema(schema, {
    ...(provider === "gemini" && { reused: "inline" as const, cycles: "throw" as const }),
    override: ({ jsonSchema }) => {
      if (provider !== "groq") return;
      for (const keyword of ["pattern", "minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems"]) {
        delete jsonSchema[keyword];
      }
    },
  });
  delete result.$schema;
  // Nested array bounds can exceed Gemini's constrained-decoding state limit.
  // The original Zod schema still enforces these bounds when validating the response.
  return provider === "gemini" ? geminiWireSchema(result, "local-array-limits") : result;
}

const upstreamError = z.object({
  error: z.object({ code: z.string().nullish(), param: z.string().nullish(), message: z.string().optional() }),
});

async function rejection(response: Response, provider: ProviderId, limits: ReturnType<typeof rateLimits>, diagnostics: ResponseDiagnostics) {
  const groq = provider === "groq";
  if (provider === "gemini") {
    const { metadata, retryAfter, failure } = await readGeminiError(response);
    diagnostics.geminiError = metadata;
    if (retryAfter !== undefined && (response.status === 429 || response.status >= 500)) {
      limits.retryAfter = Math.max(limits.retryAfter ?? 0, retryAfter);
    }
    if (failure) return failure;
  }
  if (response.status === 429) return quotaFailure(limits, groq);
  if (response.status === 408) return new AppError("provider_timeout", 504, "The analysis provider timed out.", true, limits.retryAfter);
  if (response.status === 503 || response.status === 529 || limits.retryAfter !== undefined && [500, 502, 504].includes(response.status)) {
    return new AppError("provider_overload", 503, "The analysis provider is temporarily unavailable.", true, limits.retryAfter);
  }
  if (groq && response.status === 413) return tokenLimit();
  if (groq && (response.status === 400 || response.status === 422)) {
    const parsed = upstreamError.safeParse(await response.json().catch(() => undefined));
    if (parsed.success) {
      const { code, param, message } = parsed.data.error;
      if (code === "context_length_exceeded" || code === "max_tokens_exceeded"
        || /context (?:window|length)|token limit|max(?:imum)? completion tokens/i.test(message ?? "")) return tokenLimit();
      if (code === "json_validate_failed") return new InvalidModelResponse("upstream_output_validation", true);
      if (code === "unsupported_response_format" ||
          (code === "unsupported_value" && /^response_format(?:\.|$)/.test(param ?? "")) ||
          /(?:does not support|unsupported) (?:the )?(?:json_schema|structured outputs?|response_format)/i.test(message ?? "")) {
        diagnostics.validationCategory = "unsupported_structured_output";
        return new AppError("provider_structured_output_unsupported", 503,
          "The configured AI model rejected structured responses. Ask the site owner to check the provider configuration.");
      }
    }
  }
  if ([400, 401, 403, 404].includes(response.status)) {
    return new AppError("provider_configuration", 503, "The analysis provider could not accept the current credentials or model configuration.");
  }
  return new AppError("provider_failure", 502, "The analysis provider is temporarily unavailable. Try again.", [500, 502, 503, 504, 529].includes(response.status));
}

type AdapterConfig = {
  endpoint: string;
  key: string;
  model: string;
  id: ProviderId;
  env?: ProviderEnvironment;
  correlationId?: string;
  fallback?: boolean;
};

// One warm process can honor an observed cooldown. Other instances rely on the upstream limit.
type Window = { remaining: number; until: number };
type Quota = {
  cooldown?: { until: number; failure: AppError };
  tokens?: Window;
  requests?: Window;
  inflight: Map<symbol, number>;
  local: LocalQuota;
};
const quotaByTransport = new WeakMap<typeof fetch, Map<string, Quota>>();

function observe(remaining: number | undefined, reset: number | undefined, now: number) {
  return remaining !== undefined && reset !== undefined && reset > 0
    ? { remaining, until: now + reset * 1000 } : undefined;
}

function preflight(quota: Quota, estimate: number, now: number) {
  const reserved = [...quota.inflight.values()].reduce((total, tokens) => total + tokens, 0);
  const requests = quota.requests && quota.requests.until > now ? quota.requests : undefined;
  const tokens = quota.tokens && quota.tokens.until > now ? quota.tokens : undefined;
  const requestsBlocked = requests && requests.remaining <= quota.inflight.size;
  const tokensBlocked = tokens && tokens.remaining < estimate + reserved;
  if (!requestsBlocked && !tokensBlocked) return;
  // A reservation may be released before the upstream reset. There is no reliable wait for it.
  const retryAt = Math.max(requests?.remaining === 0 ? requests.until : 0,
    tokens && tokens.remaining < estimate ? tokens.until : 0);
  return new AppError(requestsBlocked ? "provider_request_quota" : "provider_token_quota", 429,
    "The analysis provider has insufficient quota for this step. Try again shortly.", true,
    retryAt ? Math.ceil((retryAt - now) / 1000) : undefined);
}

function modelAdapter(config: AdapterConfig, request: typeof fetch): ModelProvider {
  const { endpoint, key, model, id: provider, env = {} } = config;
  const groq = provider === "groq";
  const gemini = provider === "gemini";
  const scope = (gemini ? env.GEMINI_QUOTA_SCOPE : groq ? env.GROQ_QUOTA_SCOPE : undefined)?.trim() || key;
  const quotaKey = `${provider}:${model}:${createHash("sha256").update(scope).digest("hex")}`;
  const policy = localQuotaPolicy(env, provider);
  const buckets = quotaByTransport.get(request) ?? new Map<string, Quota>();
  quotaByTransport.set(request, buckets);
  const quota: Quota = buckets.get(quotaKey) ?? { inflight: new Map(), local: new LocalQuota() };
  buckets.set(quotaKey, quota);
  const extractionWire = wireSchema(extractionSchema, provider);
  const clarificationWire = wireSchema(clarificationPatchSchema, provider);
  const auditWire = wireSchema(auditResponseSchema, provider);
  async function complete<T>(messages: Messages | AuditMessages, signal: AbortSignal, schema: z.ZodType<T>,
    wire: ReturnType<typeof wireSchema>, name: string, budget: number, operation: Operation | "audit", bestEffort = false, retryCount = 0) {
    const providerOptions = groq
      ? {
        max_completion_tokens: budget,
        ...(/^openai\/gpt-oss-(?:20b|120b)$/.test(model) && { reasoning_effort: "low", include_reasoning: false }),
      }
      : { store: false, max_completion_tokens: budget };

    const geminiRequest = gemini ? geminiPayload(messages, wire, budget, model) : undefined;
    const body = JSON.stringify(geminiRequest ?? {
      model, messages, ...providerOptions,
      response_format: { type: "json_schema", json_schema: {
        name, strict: !(groq && bestEffort), schema: wire,
      } },
    });
    // UTF-8 bytes divided by three plus framing headroom is an estimate, not a tokenizer.
    const requestBytes = Buffer.byteLength(body);
    const estimatedInputTokens = Math.ceil(requestBytes / 3) + 128;
    const estimatedTokens = estimatedInputTokens + (gemini ? 0 : budget);
    const reservation = Symbol();
    const started = performance.now();
    let status: number | undefined;
    let limits: ReturnType<typeof rateLimits> | undefined;
    const diagnostics: ResponseDiagnostics = { stage: "request" };
    let category = "success";
    let localReservation: ReturnType<LocalQuota["reserve"]>;
    try {
      const cooldown = quota.cooldown;
      if (cooldown) {
        const seconds = Math.ceil((cooldown.until - Date.now()) / 1000);
        if (seconds > 0) {
          diagnostics.stage = "cooldown";
          const { code, status, message } = cooldown.failure;
          throw new AppError(code, status, message, true, seconds);
        }
        quota.cooldown = undefined;
      }
      if (groq) {
        const blocked = preflight(quota, estimatedTokens, Date.now());
        if (blocked) {
          diagnostics.stage = "cooldown";
          throw blocked;
        }
        quota.inflight.set(reservation, estimatedTokens);
      }
      try {
        localReservation = quota.local.reserve(policy, estimatedTokens, Date.now());
      } catch (error) {
        diagnostics.stage = "cooldown";
        throw error;
      }
      let response: Response;
      try {
        response = await request(endpoint, {
          method: "POST",
          headers: { ...(gemini ? { "x-goog-api-key": key } : { Authorization: `Bearer ${key}` }), "Content-Type": "application/json" },
          body,
          signal, cache: "no-store", redirect: "error",
        });
      } catch {
        if (signal.aborted) throw new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true);
        throw new AppError("provider_network", 502, "BriefReady could not reach the analysis provider. Try again.", true);
      }

      diagnostics.stage = "provider_http";
      status = response.status;
      limits = rateLimits(response.headers, groq);
      if (groq) {
        const now = Date.now();
        quota.tokens = observe(limits.remainingTokens, limits.resetTokensSeconds, now);
        quota.requests = observe(limits.remainingRequests, limits.resetRequestsSeconds, now);
        quota.inflight.delete(reservation);
      }
      if (!response.ok) {
        const failure = await rejection(response, provider, limits, diagnostics);
        if (failure.retryAfter !== undefined && failure.retryAfter > 0) {
          const until = Date.now() + failure.retryAfter * 1000;
          if (until > (quota.cooldown?.until ?? 0)) quota.cooldown = { until, failure };
        }
        throw failure;
      }

      return await validatedCompletion(response, schema, diagnostics, gemini ? geminiCompletion : undefined);
    } catch (error) {
      if (signal.aborted) {
        category = "provider_timeout";
        throw new AppError(category, 504, "Analysis timed out or was interrupted. Retry your request.", true);
      }
      if (error instanceof InvalidModelResponse) diagnostics.validationCategory = error.validationCategory;
      category = error instanceof AppError ? error.code : "unexpected";
      throw error;
    } finally {
      quota.inflight.delete(reservation);
      const input = diagnostics.usage?.prompt_tokens;
      const output = diagnostics.usage?.completion_tokens;
      if (localReservation) quota.local.settle(localReservation, gemini ? input :
        input !== undefined && output !== undefined ? input + output : undefined);
      if (config.correlationId) console.info(JSON.stringify({
        event: "briefready.provider", correlationId: config.correlationId, operation, provider, model,
        status, stage: diagnostics.stage, finishReason: diagnostics.finishReason, responseLength: diagnostics.responseLength,
        validationCategory: diagnostics.validationCategory, validationIssueCodes: diagnostics.validationIssueCodes,
        formatting: diagnostics.formatting,
        geminiError: diagnostics.geminiError,
        geminiRequest: geminiRequest && geminiRequestShape(geminiRequest),
        structuredOutput: groq && bestEffort ? "best_effort" : "strict",
        latencyMs: Math.round(performance.now() - started), category, retryCount, rateLimits: limits,
        estimatedTokens: groq || gemini ? estimatedTokens : undefined, requestBytes, estimatedInputTokens,
        fallbackOutcome: config.fallback ? category : undefined,
        inputTokens: diagnostics.usage?.prompt_tokens, outputTokens: diagnostics.usage?.completion_tokens,
        cachedInputTokens: diagnostics.usage?.prompt_tokens_details?.cached_tokens,
        reasoningTokens: diagnostics.usage?.completion_tokens_details?.reasoning_tokens,
      }));
    }
  }
  return {
    async extract(messages, signal, operation = "analyse", bestEffort = false, retryCount = 0) {
      if (operation === "clarify") {
        const patch = await complete(messages, signal, clarificationPatchSchema, clarificationWire,
          "briefready_clarification", groq ? 2000 : gemini ? 2600 : 8500, operation, bestEffort, retryCount);
        return { ...patch, title: null, summary: [] };
      }
      const budget = gemini ? 6500 : !groq ? 8500 : messages[1].content.length <= 2500 ? 3000 : 4600;
      return complete(messages, signal, extractionSchema, extractionWire, "briefready_extraction", budget, operation, bestEffort, retryCount);
    },
    audit(messages, signal, retryCount) {
      const { decisions } = JSON.parse(messages[1].content) as { decisions?: unknown[] };
      const budget = (groq || gemini) && Array.isArray(decisions) ? Math.min(4500, 600 + decisions.length * 140) : 4500;
      return complete(messages, signal, auditResponseSchema, auditWire, "briefready_semantic_audit", budget, "audit", false, retryCount);
    },
  };
}

const endpoints = {
  groq: "https://api.groq.com/openai/v1/chat/completions",
  openai: "https://api.openai.com/v1/chat/completions",
};

export function openAIProvider(key: string, model: string, request: typeof fetch = fetch): ModelProvider {
  return modelAdapter({ endpoint: endpoints.openai, key, model, id: "openai" }, request);
}

export function groqProvider(key: string, model: string, request: typeof fetch = fetch): ModelProvider {
  return modelAdapter({ endpoint: endpoints.groq, key, model, id: "groq" }, request);
}

export function configuredProvider(env: ProviderEnvironment = process.env, request: typeof fetch = fetch,
  correlationId: string = randomUUID(), onFallback?: () => void) {
  const { id, key, model } = requireProviderConfig(env);
  const endpoint = id === "gemini"
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent` : endpoints[id];
  const primary = modelAdapter({ endpoint, key, model, id, correlationId, env }, request);
  if (id === "gemini") {
    const fallback = fallbackProviderConfig(env);
    if (fallback) {
      try {
        primary.crossProviderFallback = modelAdapter(
          { ...fallback, endpoint: endpoints.groq, correlationId, env, fallback: true }, request);
        primary.onFallback = onFallback;
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== "provider_configuration") throw error;
      }
    }
  }
  const legacyFallback = env.GROQ_FALLBACK_MODEL?.trim();
  if (id === "groq" && legacyFallback && legacyFallback !== model) {
    if (legacyFallback !== "openai/gpt-oss-20b") {
      throw new AppError("provider_configuration", 503, "The site owner must configure a supported analysis fallback.");
    }
    primary.fallback = modelAdapter({ endpoint, key, model: legacyFallback, id, correlationId, env, fallback: true }, request);
  }
  return primary;
}

const temporaryFailures = new Set(["provider_failure", "provider_overload", "provider_timeout", "provider_network"]);
const switchableFailures = new Set([...temporaryFailures, "provider_rate_limit", "provider_request_quota",
  "provider_token_quota", "invalid_model_response", "provider_truncated"]);

export async function runProviderStage<T>(
  provider: ModelProvider, requestSignal: AbortSignal, timeouts: readonly number[], operation: Operation | "audit",
  perform: (adapter: ModelProvider, signal: AbortSignal, index: number, previous?: AppError) => Promise<T>,
) {
  let adapter = provider;
  let previous: AppError | undefined;
  const timeoutError = () => new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true);
  for (const [index, timeout] of timeouts.entries()) {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(timeout)]);
    let abort: (() => void) | undefined;
    try {
      return await Promise.race([
        Promise.resolve().then(() => {
          signal.throwIfAborted();
          if (adapter === provider.crossProviderFallback) provider.onFallback?.();
          return perform(adapter, signal, index, previous);
        }),
        new Promise<never>((_, reject) => {
          abort = () => reject(timeoutError());
          if (signal.aborted) abort();
          else signal.addEventListener("abort", abort, { once: true });
        }),
      ]);
    } catch (error) {
      const failure = signal.aborted ? timeoutError() : error;
      if (!(failure instanceof AppError) || index + 1 >= timeouts.length || requestSignal.aborted) throw failure;
      const crossProvider = provider.crossProviderFallback;
      if (crossProvider && switchableFailures.has(failure.code) && (failure.retryable || failure.code === "provider_truncated")) {
        adapter = crossProvider;
      } else {
        if (operation === "audit" || !failure.retryable || failure.status === 429 || failure.retryAfter !== undefined) throw failure;
        if (provider.fallback && temporaryFailures.has(failure.code)) adapter = provider.fallback;
      }
      previous = failure;
    } finally {
      if (abort) signal.removeEventListener("abort", abort);
    }
  }
  throw new InvalidModelResponse("schema_constraints");
}

export function extractWithRetry(
  provider: ModelProvider, messages: Messages, requestSignal: AbortSignal,
  { firstTimeout = 22_000, retryTimeout = 15_000, operation = "analyse" }: {
    firstTimeout?: number; retryTimeout?: number; operation?: Operation;
  } = {},
) {
  return runProviderStage(provider, requestSignal, [firstTimeout, retryTimeout], operation, async (adapter, signal, index, previous) => {
    let input = messages;
    let bestEffort = false;
    if (previous?.code === "invalid_model_response" && adapter === provider) {
      bestEffort = previous instanceof InvalidModelResponse && previous.retryWithBestEffort;
      input = [
        { ...messages[0], content: messages[0].content + "\nThe previous result did not validate. Return valid JSON for the specified schema. Keep descriptions and quotes brief and exact. Omit unrelated rows and extra fields." },
        messages[1],
      ];
    }
    const result = await adapter.extract(input, signal, operation, bestEffort, index);
    const parsed = extractionSchema.safeParse(result);
    if (!parsed.success) throw new InvalidModelResponse("schema_constraints");
    return parsed.data;
  });
}
