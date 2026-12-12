import { z } from "zod";
import { extractionSchema, type Extraction } from "../models";
import { auditResponseSchema, type AuditMessages } from "./semantic-audit";
import { AppError } from "./errors";
import { requireProviderConfig, type ProviderEnvironment } from "./provider-config";
import type { extractionMessages } from "./prompt";

type Messages = ReturnType<typeof extractionMessages>;
type Operation = "analyse" | "clarify";
export interface ModelProvider {
  audit?(messages: AuditMessages, signal: AbortSignal): Promise<unknown>;
  extract(messages: Messages, signal: AbortSignal, operation?: Operation, bestEffort?: boolean): Promise<Extraction>;
}

const envelope = z.object({
  choices: z.array(z.object({ finish_reason: z.string().nullable().optional(), message: z.object({
    content: z.string().nullable(),
    refusal: z.string().nullable().optional(),
  }) })).min(1),
});

class InvalidModelResponse extends AppError {
  constructor(readonly retryWithBestEffort = false) {
    super("invalid_model_response", 502, "The analysis was incomplete or invalid. Retry the request.", true);
  }
}
const tokenLimit = () => new AppError("provider_token_limit", 422, "This analysis exceeded the provider’s token limit. Shorten the request or start a focused brief.");
function wireSchema(schema: z.ZodType, groq: boolean) {
  const result = z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      if (!groq) return;
      for (const keyword of ["pattern", "minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems"]) {
        delete jsonSchema[keyword];
      }
    },
  });
  delete result.$schema;
  return result;
}

const upstreamError = z.object({
  error: z.object({ code: z.string().nullish(), message: z.string().optional() }),
});

async function rejection(response: Response, groq: boolean) {
  if (response.status === 429) {
    const retryAfter = groq ? response.headers.get("retry-after") : null;
    const seconds = retryAfter && /^\d{1,9}$/.test(retryAfter) ? Number(retryAfter) : undefined;
    const message = seconds
      ? `The analysis provider is busy or over its quota. Try again in ${seconds} seconds.`
      : "The analysis provider is busy or over its quota. Try again after its limit resets.";
    return new AppError("provider_rate_limit", 429, message, true, seconds);
  }
  if (groq && response.status === 413) return tokenLimit();
  if (groq && (response.status === 400 || response.status === 422)) {
    const parsed = upstreamError.safeParse(await response.json().catch(() => undefined));
    if (parsed.success) {
      const { code, message } = parsed.data.error;
      if (code === "context_length_exceeded" || code === "max_tokens_exceeded"
        || /context (?:window|length)|token limit|max(?:imum)? completion tokens/i.test(message ?? "")) return tokenLimit();
      if (code === "json_validate_failed") return new InvalidModelResponse(true);
    }
  }
  if ([400, 401, 403, 404].includes(response.status)) {
    return new AppError("provider_configuration", 503, "The analysis provider could not accept the current credentials or model configuration.");
  }
  return new AppError("provider_failure", 502, "The analysis provider is temporarily unavailable. Try again.", response.status >= 500);
}

type AdapterConfig = {
  endpoint: string;
  key: string;
  model: string;
  groq?: boolean;
};

function chatCompletionsProvider(config: AdapterConfig, request: typeof fetch): ModelProvider {
  const { endpoint, key, model, groq = false } = config;
  const extractionWire = wireSchema(extractionSchema, groq);
  const auditWire = wireSchema(auditResponseSchema, groq);
  async function complete<T>(messages: Messages | AuditMessages, signal: AbortSignal, schema: z.ZodType<T>,
    wire: ReturnType<typeof wireSchema>, name: string, budget: number, bestEffort = false) {
    const providerOptions = groq
      ? {
        max_completion_tokens: budget,
        ...(/^openai\/gpt-oss-(?:20b|120b)$/.test(model) && { reasoning_effort: "low", include_reasoning: false }),
      }
      : { store: false, max_completion_tokens: budget };

    let response: Response;
    try {
      response = await request(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model, messages, ...providerOptions,
          response_format: { type: "json_schema", json_schema: {
            name, strict: !(groq && bestEffort), schema: wire,
          } },
        }),
        signal, cache: "no-store",
      });
    } catch {
      if (signal.aborted) throw new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true);
      throw new AppError("provider_network", 502, "BriefReady could not reach the analysis provider. Try again.", true);
    }

    if (!response.ok) throw await rejection(response, groq);

    try {
      const { choices } = envelope.parse(await response.json());
      const { finish_reason: finishReason, message: { content, refusal } } = choices[0];
      if (refusal || finishReason === "content_filter") {
        throw new AppError("provider_refusal", 422, "The provider could not analyse this request. Review what you submitted and try again.");
      }
      if (finishReason === "length") throw tokenLimit();
      if (!content || content.length > 100_000) throw new InvalidModelResponse();
      return schema.parse(JSON.parse(content));
    } catch (error) {
      if (signal.aborted) throw new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true);
      if (error instanceof AppError) throw error;
      throw new InvalidModelResponse();
    }
  }
  return {
    extract(messages, signal, operation = "analyse", bestEffort = false) {
      const budget = !groq ? 8500 : operation === "clarify" ? 2000 : messages[1].content.length <= 2500 ? 3000 : 4600;
      return complete(messages, signal, extractionSchema, extractionWire, "briefready_extraction", budget, bestEffort);
    },
    audit(messages, signal) {
      return complete(messages, signal, auditResponseSchema, auditWire, "briefready_semantic_audit", 4500);
    },
  };
}

export function openAIProvider(key: string, model: string, request: typeof fetch = fetch): ModelProvider {
  return chatCompletionsProvider({ endpoint: "https://api.openai.com/v1/chat/completions", key, model }, request);
}

export function groqProvider(key: string, model: string, request: typeof fetch = fetch): ModelProvider {
  return chatCompletionsProvider({ endpoint: "https://api.groq.com/openai/v1/chat/completions", key, model, groq: true }, request);
}

export function configuredProvider(env: ProviderEnvironment = process.env, request: typeof fetch = fetch) {
  const { id, key, model } = requireProviderConfig(env);
  return id === "groq" ? groqProvider(key, model, request) : openAIProvider(key, model, request);
}

export async function extractWithRetry(
  provider: ModelProvider, messages: Messages, requestSignal: AbortSignal,
  { firstTimeout = 22_000, retryTimeout = 15_000, operation = "analyse" }: {
    firstTimeout?: number; retryTimeout?: number; operation?: Operation;
  } = {},
) {
  let attemptMessages = messages;
  let bestEffort = false;
  for (const [index, timeout] of [firstTimeout, retryTimeout].entries()) {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(timeout)]);
    let abort: (() => void) | undefined;
    try {
      // Enforce the budget even if an adapter fails to cooperate with cancellation.
      const result = await Promise.race([
        Promise.resolve().then(() => {
          signal.throwIfAborted();
          return provider.extract(attemptMessages, signal, operation, bestEffort);
        }),
        new Promise<never>((_, reject) => {
          abort = () => reject(new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true));
          if (signal.aborted) abort();
          else signal.addEventListener("abort", abort, { once: true });
        }),
      ]);
      const parsed = extractionSchema.safeParse(result);
      if (!parsed.success) throw new InvalidModelResponse();
      return parsed.data;
    } catch (error) {
      const failure = requestSignal.aborted || signal.aborted
        ? new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true)
        : error;
      if (!(failure instanceof AppError) || !failure.retryable || failure.status === 429 || index === 1 || requestSignal.aborted) throw failure;
      if (failure.code === "invalid_model_response") {
        bestEffort = failure instanceof InvalidModelResponse && failure.retryWithBestEffort;
        attemptMessages = [
          { ...messages[0], content: messages[0].content + "\nThe previous result did not validate. Return the complete schema with short quotes and questions, unique kebab-case keys, and no extra fields." },
          messages[1],
        ];
      }
    } finally {
      if (abort) signal.removeEventListener("abort", abort);
    }
  }
  throw new InvalidModelResponse();
}
