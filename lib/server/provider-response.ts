import { z } from "zod";
import { AppError } from "./errors";
import type { GeminiErrorMetadata } from "./gemini-diagnostics";

const envelopeSchema = z.object({
  choices: z.array(z.object({
    finish_reason: z.string().nullish(),
    message: z.object({
      content: z.string().nullish(),
      refusal: z.string().nullish(),
    }),
  })).min(1),
});

const usageSchema = z.object({
  prompt_tokens: z.number().int().nonnegative().optional(),
  completion_tokens: z.number().int().nonnegative().optional(),
  prompt_tokens_details: z.object({ cached_tokens: z.number().int().nonnegative() }).optional(),
  completion_tokens_details: z.object({ reasoning_tokens: z.number().int().nonnegative() }).optional(),
});

type ValidationCategory =
  | "upstream_output_validation" | "unsupported_structured_output"
  | "invalid_envelope_json" | "unreadable_body" | "invalid_envelope"
  | "unexpected_finish" | "truncated_content" | "empty_content" | "oversized_content"
  | "invalid_content_json" | "missing_fields" | "incorrect_field_types" | "schema_constraints";

export type ResponseDiagnostics = {
  stage: "request" | "cooldown" | "provider_http" | "envelope_json" | "envelope_schema"
    | "completion" | "content_json" | "response_schema" | "validated";
  finishReason?: "stop" | "length" | "content_filter" | "tool_calls" | "function_call" | "other";
  responseLength?: number;
  formatting?: "json_fence";
  validationCategory?: ValidationCategory;
  validationIssueCodes?: z.core.$ZodIssue["code"][];
  usage?: z.infer<typeof usageSchema>;
  geminiError?: GeminiErrorMetadata;
};

export class InvalidModelResponse extends AppError {
  constructor(readonly validationCategory: ValidationCategory, readonly retryWithBestEffort = false) {
    super("invalid_model_response", 502,
      "The AI returned an incomplete or invalid analysis. Try again, or submit a shorter request if the problem repeats.", true);
  }
}

function schemaFailure(value: unknown, issues: readonly z.core.$ZodIssue[]): ValidationCategory {
  const invalidTypes = issues.filter(({ code }) => code === "invalid_type");
  const missingField = invalidTypes.some(({ path }) => path.length > 0 && path.reduce<unknown>((parent, key) =>
    parent && typeof parent === "object" && Object.hasOwn(parent, key)
      ? (parent as Record<PropertyKey, unknown>)[key] : undefined, value) === undefined);
  if (missingField) return "missing_fields";
  return invalidTypes.length ? "incorrect_field_types" : "schema_constraints";
}

function chatCompletion(data: unknown, diagnostics: ResponseDiagnostics) {
  diagnostics.usage = usageSchema.safeParse((data as { usage?: unknown } | null)?.usage).data;
  const envelope = envelopeSchema.safeParse(data);
  if (!envelope.success) throw new InvalidModelResponse("invalid_envelope");

  diagnostics.stage = "completion";
  const { finish_reason: finish, message: { content, refusal } } = envelope.data.choices[0];
  diagnostics.finishReason = finish === "stop" || finish === "length" || finish === "content_filter"
    || finish === "tool_calls" || finish === "function_call" ? finish : finish == null ? undefined : "other";
  diagnostics.responseLength = content?.length ?? 0;
  if (refusal || finish === "content_filter") {
    throw new AppError("provider_refusal", 422, "The provider could not analyse this request. Review what you submitted and try again.");
  }
  if (finish === "length") {
    diagnostics.validationCategory = "truncated_content";
    throw new AppError("provider_truncated", 422, "The provider returned an incomplete response. Try a more focused request or answer.");
  }
  if (finish != null && finish !== "stop") throw new InvalidModelResponse("unexpected_finish");
  return content;
}

export async function validatedCompletion<T>(
  response: Response, schema: z.ZodType<T>, diagnostics: ResponseDiagnostics,
  decode: (data: unknown, diagnostics: ResponseDiagnostics) => string | null | undefined = chatCompletion,
): Promise<T> {
  diagnostics.stage = "envelope_json";
  let data: unknown;
  try {
    data = await response.json();
  } catch (error) {
    throw new InvalidModelResponse(error instanceof SyntaxError ? "invalid_envelope_json" : "unreadable_body");
  }

  diagnostics.stage = "envelope_schema";
  const content = decode(data, diagnostics);
  diagnostics.responseLength = content?.length ?? 0;
  if (!content?.trim()) throw new InvalidModelResponse("empty_content");
  if (content.length > 100_000) throw new InvalidModelResponse("oversized_content");

  diagnostics.stage = "content_json";
  const trimmed = content.trim();
  // Unwrap one complete JSON fence without changing anything inside the JSON.
  const fenced = trimmed.match(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
  if (fenced) diagnostics.formatting = "json_fence";
  let payload: unknown;
  try {
    payload = JSON.parse(fenced?.[1] ?? trimmed);
  } catch {
    throw new InvalidModelResponse("invalid_content_json");
  }

  diagnostics.stage = "response_schema";
  const validated = schema.safeParse(payload);
  if (!validated.success) {
    diagnostics.validationIssueCodes = [...new Set(validated.error.issues.map(({ code }) => code))];
    throw new InvalidModelResponse(schemaFailure(payload, validated.error.issues));
  }
  diagnostics.stage = "validated";
  return validated.data;
}
