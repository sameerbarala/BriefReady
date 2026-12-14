import { z } from "zod";
import { AppError } from "./errors";
import { defaultGeminiModel } from "./provider-config";
import { InvalidModelResponse, type ResponseDiagnostics } from "./provider-response";

type Messages = readonly { role: string; content: string }[];

const schemaKeywords = new Set([
  "type", "title", "description", "enum", "format", "items", "minItems", "maxItems",
  "minimum", "maximum", "anyOf", "oneOf", "properties", "additionalProperties", "required",
]);

type SchemaProjection = "bounded" | "local-array-limits";
const arrayBounds = new Set(["minItems", "maxItems"]);

// Project generated, inline Zod schemas onto the documented REST schema subset.
export function geminiWireSchema(
  schema: Record<string, unknown>, projection: SchemaProjection = "bounded",
): Record<string, unknown> {
  if (Object.hasOwn(schema, "$ref") || Object.hasOwn(schema, "$defs") || Object.hasOwn(schema, "definitions")) {
    throw new AppError("provider_schema_invalid", 503, "The Gemini output schema must use inline definitions.");
  }
  const project = (child: Record<string, unknown>) => geminiWireSchema(child, projection);
  const projected = Object.fromEntries(Object.entries(schema).flatMap(([key, value]) => {
    if (!schemaKeywords.has(key) || projection === "local-array-limits" && arrayBounds.has(key)) return [];
    if (key === "properties") {
      return [[key, Object.fromEntries(Object.entries(value as Record<string, Record<string, unknown>>)
        .map(([name, child]) => [name, project(child)]))]];
    }
    if (key === "anyOf" || key === "oneOf") return [[key, (value as Record<string, unknown>[]).map(project)]];
    if (key === "items" || key === "additionalProperties" && typeof value === "object") {
      return [[key, project(value as Record<string, unknown>)]];
    }
    return [[key, value]];
  }));
  if (typeof schema.const === "string" || typeof schema.const === "number") projected.enum = [schema.const];
  // Zod emits an anyOf for nullable fields. Use the equivalent native type union
  // when the non-null arm has no value constraints that would reject null.
  const union = projected.anyOf as Record<string, unknown>[] | undefined;
  if (Object.keys(projected).length === 1 && union?.length === 2) {
    const nullArm = union.find((arm) => arm.type === "null" && Object.keys(arm).length === 1);
    const typed = union.find((arm) => typeof arm.type === "string" && arm.type !== "null" &&
      !arm.enum && !arm.anyOf && !arm.oneOf);
    if (nullArm && typed) return { ...typed, type: [typed.type, "null"] };
  }
  return projected;
}

export function geminiPayload(messages: Messages, wire: Record<string, unknown>, budget: number, model: string) {
  return {
    systemInstruction: { parts: [{ text: messages[0].content }] },
    contents: [{ role: "user", parts: [{ text: messages[1].content }] }],
    generationConfig: {
      responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: wire } },
      maxOutputTokens: budget,
      // Flash-Lite supports levels. Retain the model default for other configured models.
      ...(model === defaultGeminiModel && { thinkingConfig: { thinkingLevel: "LOW" } }),
    },
  };
}

const count = z.number().int().nonnegative().optional();
const usageSchema = z.object({
  promptTokenCount: count, candidatesTokenCount: count, cachedContentTokenCount: count, thoughtsTokenCount: count,
});
const envelopeSchema = z.object({
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  candidates: z.array(z.object({
    finishReason: z.string().optional(),
    content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })).optional() }).optional(),
  })).optional(),
});
const policyFinish = new Set([
  "SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "MODEL_ARMOR",
  "LANGUAGE", "JAILBREAK", "IMAGE_SAFETY", "IMAGE_PROHIBITED_CONTENT", "IMAGE_RECITATION",
]);

export function geminiCompletion(data: unknown, diagnostics: ResponseDiagnostics) {
  const usage = usageSchema.safeParse((data as { usageMetadata?: unknown } | null)?.usageMetadata).data;
  if (usage) diagnostics.usage = {
    prompt_tokens: usage.promptTokenCount, completion_tokens: usage.candidatesTokenCount,
    prompt_tokens_details: usage.cachedContentTokenCount === undefined ? undefined : { cached_tokens: usage.cachedContentTokenCount },
    completion_tokens_details: usage.thoughtsTokenCount === undefined ? undefined : { reasoning_tokens: usage.thoughtsTokenCount },
  };
  const envelope = envelopeSchema.safeParse(data);
  if (!envelope.success) throw new InvalidModelResponse("invalid_envelope");
  diagnostics.stage = "completion";
  const { promptFeedback, candidates } = envelope.data;
  const candidate = candidates?.[0];
  const finish = candidate?.finishReason;
  if (promptFeedback?.blockReason && promptFeedback.blockReason !== "BLOCK_REASON_UNSPECIFIED" ||
      finish && policyFinish.has(finish)) {
    diagnostics.finishReason = "content_filter";
    throw new AppError("provider_refusal", 422, "The provider could not analyse this request. Review what you submitted and try again.");
  }
  if (!candidate) throw new InvalidModelResponse("invalid_envelope");
  diagnostics.finishReason = finish === "STOP" ? "stop" : finish === "MAX_TOKENS" ? "length" : "other";
  const content = candidate.content?.parts?.filter(({ thought }) => !thought).map(({ text }) => text ?? "").join("");
  diagnostics.responseLength = content?.length ?? 0;
  if (finish === "MAX_TOKENS") throw new InvalidModelResponse("truncated_content");
  if (finish !== "STOP") throw new InvalidModelResponse("unexpected_finish");
  return content;
}
