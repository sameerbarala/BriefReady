import { z } from "zod";
import { AppError } from "./errors";
import type { geminiPayload } from "./gemini";

const statuses = z.enum([
  "INVALID_ARGUMENT", "FAILED_PRECONDITION", "UNAUTHENTICATED", "PERMISSION_DENIED", "NOT_FOUND",
  "RESOURCE_EXHAUSTED", "UNAVAILABLE", "INTERNAL", "DEADLINE_EXCEEDED", "CANCELLED",
]);

const errorSchema = z.object({
  error: z.object({
    status: z.string().optional(),
    code: z.number().int().min(100).max(599).optional(),
    message: z.string().optional(),
    details: z.array(z.unknown()).optional(),
  }),
});
const detailSchema = z.object({
  "@type": z.string(),
  fieldViolations: z.array(z.unknown()).optional(),
  reason: z.string().optional(),
  retryDelay: z.string().optional(),
});
const violationSchema = z.object({ field: z.string() });

const schemaFields = new Set([
  "responseformat", "responsejsonschema", "responseschema", "responsemimetype", "schema", "additionalproperties",
  "properties", "items", "required", "type", "enum", "anyof", "oneof", "minimum", "maximum", "minitems", "maxitems",
]);
const pathFields = new Set([
  ...schemaFields, "generatecontentrequest", "generationconfig", "text", "thinkingconfig", "thinkinglevel", "thinkingbudget",
  "maxoutputtokens", "temperature", "topk", "topp", "contents", "parts", "role", "systeminstruction", "mimetype", "model",
  "decisions", "conflicts", "title", "summary", "isprojectrequest", "sourceid", "occurrence", "key", "keys", "status",
  "category", "description", "intent", "evidence", "question", "explanation", "needsreview", "id", "verdict", "issue", "quote",
]);
const normalize = (field: string) => field.replace(/_/g, "").toLowerCase();
function safePath(field: string) {
  if (field.length > 240 || !/^[a-z][a-z0-9_.\[\]]*$/i.test(field)) return undefined;
  const path = field.replace(/\[\d+\]/g, "[]").split(".");
  if (!pathFields.has(normalize(path[0].replace(/\[\]$/, "")))) return undefined;
  return path.map((segment) => {
    const name = normalize(segment.replace(/\[\]$/, ""));
    return pathFields.has(name) ? name + (segment.endsWith("[]") ? "[]" : "") : "*";
  }).join(".");
}

export type GeminiErrorMetadata = {
  googleStatus?: z.infer<typeof statuses>;
  googleCode?: number;
  message: string;
  fields: string[];
};

export async function readGeminiError(response: Response) {
  const google = errorSchema.safeParse(await response.json().catch(() => undefined)).data?.error;
  const details = (google?.details ?? []).slice(0, 30).flatMap((value) => detailSchema.safeParse(value).data ?? []);
  const fields = [...new Set(details.filter((item) => item["@type"] === "type.googleapis.com/google.rpc.BadRequest")
    .flatMap((item) => (item.fieldViolations ?? []).slice(0, 20).flatMap((value) => {
      const field = violationSchema.safeParse(value).data?.field;
      const path = field && safePath(field);
      return path ? [path] : [];
    })))].slice(0, 20);
  const googleStatus = statuses.safeParse(google?.status).data;
  const message = google?.message?.slice(0, 4000) ?? "";
  const reasons = details.filter((item) => item["@type"] === "type.googleapis.com/google.rpc.ErrorInfo")
    .map((item) => item.reason);
  const schemaRejected = fields.some((field) => field.split(".").some((part) => schemaFields.has(normalize(part)))) ||
    /schema (?:is too complex|exceeds|contains|must|is invalid)|(?:invalid|unsupported) (?:response |json )?schema|response[_ ]?(?:json[_ ]?schema|format|mime[_ ]?type)/i.test(message) ||
    /schema produces a constraint that has too many states/i.test(message);
  const retryDelays = details.flatMap((item) => item["@type"] === "type.googleapis.com/google.rpc.RetryInfo" &&
    /^\d{1,9}(?:\.\d{1,9})?s$/.test(item.retryDelay ?? "")
    ? [Math.ceil(Number(item.retryDelay!.slice(0, -1)))] : []);

  let failure: AppError | undefined;
  let safeMessage = "Google rejected the request.";
  const fail = (code: string, detail: string, userMessage: string) => {
    safeMessage = detail;
    failure = new AppError(code, 503, userMessage);
  };
  if (response.status === 401 || googleStatus === "UNAUTHENTICATED" || reasons.includes("API_KEY_INVALID") ||
      response.status === 400 && /api key (?:not valid|is invalid)/i.test(message)) {
    fail("provider_authentication", "Google rejected the credentials.", "Gemini could not authenticate. Ask the site owner to check the API credentials.");
  } else if (response.status === 403 || googleStatus === "PERMISSION_DENIED" || googleStatus === "FAILED_PRECONDITION" ||
      response.status === 400 && /(?:location is not supported|free tier is not available in your country)/i.test(message)) {
    fail("provider_access_denied", "Google denied access or requires a project precondition.",
      "Gemini is unavailable for this project or deployment. Ask the site owner to check access.");
  } else if (response.status === 404 || googleStatus === "NOT_FOUND" ||
      response.status === 400 && /model (?:is not found|is not supported|does not support generatecontent)/i.test(message)) {
    fail("provider_model_unavailable", "The requested model or method is unavailable.",
      "The selected Gemini model is unavailable. Ask the site owner to check model access.");
  } else if (response.status === 400 && schemaRejected) {
    fail("provider_schema_invalid", "Google rejected the structured-output configuration.",
      "Gemini rejected the analysis output format. Ask the site owner to check the server diagnostics.");
  } else if (response.status === 400) {
    fail("provider_request_invalid", "Google rejected the request parameters.",
      "Gemini rejected the analysis request. Ask the site owner to check the server diagnostics.");
  } else if (response.status === 429) {
    safeMessage = "Google reported quota exhaustion.";
  } else if (response.status === 503 || response.status === 529) {
    safeMessage = "Google reported temporary unavailability.";
  }
  return {
    metadata: { googleStatus, googleCode: google?.code, message: safeMessage, fields } satisfies GeminiErrorMetadata,
    retryAfter: retryDelays.length ? Math.max(...retryDelays) : undefined,
    failure,
  };
}

export function geminiRequestShape(request: ReturnType<typeof geminiPayload>) {
  const generation = request.generationConfig;
  const schema = generation.responseFormat.text.schema;
  let nodes = 0;
  let maxDepth = 0;
  function visit(node: Record<string, unknown>, depth: number) {
    nodes++;
    maxDepth = Math.max(maxDepth, depth);
    const children = [
      ...Object.values((node.properties ?? {}) as Record<string, unknown>),
      ...[node.items, node.additionalProperties],
      ...((node.anyOf ?? []) as unknown[]), ...((node.oneOf ?? []) as unknown[]),
    ];
    for (const child of children) {
      if (child && typeof child === "object") visit(child as Record<string, unknown>, depth + 1);
    }
  }
  visit(schema, 1);
  return { fields: Object.keys(request), generationFields: Object.keys(generation),
    schema: { bytes: Buffer.byteLength(JSON.stringify(schema)), nodes, maxDepth } };
}
