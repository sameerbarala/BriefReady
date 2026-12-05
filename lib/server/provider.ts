import { z } from "zod";
import { extractionSchema, type Extraction } from "../models";
import { AppError } from "./errors";
import type { extractionMessages } from "./prompt";

type Messages = ReturnType<typeof extractionMessages>;
export interface ModelProvider {
  extract(messages: Messages, signal: AbortSignal): Promise<Extraction>;
}

const envelope = z.object({
  choices: z.array(z.object({ message: z.object({
    content: z.string().nullable(),
    refusal: z.string().nullable().optional(),
  }) })).min(1),
});

const invalidResponse = () => new AppError("invalid_model_response", 502, "The analysis was incomplete or invalid. Retry the request.", true);
const wireSchema = z.toJSONSchema(extractionSchema);
const { $schema: schemaDialect, ...structuredSchema } = wireSchema;
void schemaDialect;

export function openAIProvider(key: string, model: string, request: typeof fetch = fetch): ModelProvider {
  return {
    async extract(messages, signal) {
      let response: Response;
      try {
        response = await request("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model, messages, store: false, max_completion_tokens: 8500,
            response_format: { type: "json_schema", json_schema: { name: "briefready_extraction", strict: true, schema: structuredSchema } },
          }),
          signal, cache: "no-store",
        });
      } catch {
        if (signal.aborted) throw new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true);
        throw new AppError("provider_network", 502, "BriefReady could not reach the analysis provider. Try again.", true);
      }

      if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 400) {
        throw new AppError("provider_configuration", 503, "The analysis provider could not accept the current credentials or model configuration.");
      }
      if (response.status === 429) throw new AppError("provider_rate_limit", 429, "The analysis provider is busy or over its quota. Try again shortly.", true);
      if (!response.ok) throw new AppError("provider_failure", 502, "The analysis provider is temporarily unavailable. Try again.", response.status >= 500);

      try {
        const { choices } = envelope.parse(await response.json());
        const { content, refusal } = choices[0].message;
        if (refusal) throw new AppError("provider_refusal", 422, "The provider could not analyse this request. Review what you submitted and try again.");
        return extractionSchema.parse(JSON.parse(content ?? ""));
      } catch (error) {
        if (signal.aborted) throw new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true);
        if (error instanceof AppError) throw error;
        throw invalidResponse();
      }
    },
  };
}

type ProviderEnvironment = Readonly<Record<string, string | undefined>>;

export function providerConfigured(env: ProviderEnvironment = process.env) {
  return (env.LLM_PROVIDER ?? "openai") === "openai" && Boolean(env.OPENAI_API_KEY?.trim() && env.OPENAI_MODEL?.trim());
}

export function configuredProvider(env: ProviderEnvironment = process.env) {
  if (!providerConfigured(env)) throw new AppError("provider_unconfigured", 503, "Live analysis is unavailable. The site owner must configure an AI provider.");
  return openAIProvider(env.OPENAI_API_KEY!.trim(), env.OPENAI_MODEL!.trim());
}

export async function extractWithRetry(
  provider: ModelProvider, messages: Messages, requestSignal: AbortSignal,
  { firstTimeout = 22_000, retryTimeout = 15_000 } = {},
) {
  for (const [index, timeout] of [firstTimeout, retryTimeout].entries()) {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(timeout)]);
    try {
      // Enforce the budget even if an adapter fails to cooperate with cancellation.
      const result = await Promise.race([
        Promise.resolve().then(() => {
          signal.throwIfAborted();
          return provider.extract(messages, signal);
        }),
        new Promise<never>((_, reject) => {
          const abort = () => reject(new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true));
          if (signal.aborted) abort();
          else signal.addEventListener("abort", abort, { once: true });
        }),
      ]);
      const parsed = extractionSchema.safeParse(result);
      if (!parsed.success) throw invalidResponse();
      return parsed.data;
    } catch (error) {
      const failure = requestSignal.aborted || signal.aborted
        ? new AppError("provider_timeout", 504, "Analysis timed out or was interrupted. Retry your request.", true)
        : error;
      if (!(failure instanceof AppError) || !failure.retryable || failure.status === 429 || index === 1 || requestSignal.aborted) throw failure;
    }
  }
  throw invalidResponse();
}
