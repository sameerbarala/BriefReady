import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { analysisSchema, clarificationPatchSchema, extractionSchema } from "../lib/models";
import { createApi } from "../lib/server/api";
import { geminiCompletion, geminiWireSchema } from "../lib/server/gemini";
import { extractionMessages } from "../lib/server/prompt";
import { configuredProvider, extractWithRetry } from "../lib/server/provider";
import { providerDisplayName, providerStatus, stateSigningSecret, type ProviderEnvironment } from "../lib/server/provider-config";
import { auditResponseSchema, type AuditMessages } from "../lib/server/semantic-audit";
import { validatedCompletion } from "../lib/server/provider-response";
import { auditSupported } from "./dependency-fixtures";
import { demoRequest, launchAnswer, launchExtraction, websiteExtraction } from "./fixtures";

const config = { LLM_PROVIDER: "gemini", GEMINI_API_KEY: "gemini-fixture-key", GEMINI_ELIGIBILITY_CONFIRMED: "true" };
const withFallback = { ...config, GROQ_API_KEY: "groq-fixture-key", LLM_FALLBACK_ENABLED: "true", LLM_FALLBACK_PROVIDER: "groq" };
const signal = () => new AbortController().signal;
const messages = extractionMessages([{ id: "request", kind: "request", questionId: null, text: demoRequest }]);
const post = (data: unknown, attempt?: string) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json", ...(attempt && { "X-BriefReady-Attempt": attempt }) },
  body: JSON.stringify(data),
});
const gemini = (payload: unknown) => Response.json({
  candidates: [{ finishReason: "STOP", content: { parts: [{ thought: true, text: "PRIVATE_REASONING" }, { text: JSON.stringify(payload) }] } }],
  usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 50, thoughtsTokenCount: 10, cachedContentTokenCount: 22 },
});
const groq = (payload: unknown) => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(payload) } }] });
const parse = async (response: Response) => analysisSchema.parse(await response.json());
const apiFor = (request: typeof fetch, env: ProviderEnvironment = config) => createApi({
  guard() {}, secret: () => "fixture-signing-secret",
  provider: (id, onFallback) => configuredProvider(env, request, id, onFallback),
});

function bodyOf(init?: RequestInit) {
  return JSON.parse(String(init?.body));
}

async function geminiAudit(_url: unknown, init?: RequestInit) {
  const body = bodyOf(init);
  const audit = await auditSupported([
    { role: "system", content: body.systemInstruction.parts[0].text },
    { role: "user", content: body.contents[0].parts[0].text },
  ]);
  return gemini(audit);
}

afterEach(() => vi.restoreAllMocks());

it("uses one Gemini request per extraction, audit and narrow wire patch, and reports numeric usage only", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const { isProjectRequest, decisions, conflicts } = launchExtraction;
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(gemini(websiteExtraction)).mockImplementationOnce(geminiAudit)
    .mockResolvedValueOnce(gemini({ isProjectRequest, decisions, conflicts })).mockImplementationOnce(geminiAudit);
  const api = apiFor(request, withFallback);
  const initial = await parse(await api.analyse(post({ request: demoRequest })));
  const final = await parse(await api.clarify(post({ state: initial.state, questionId: "question-deadline-date", answer: launchAnswer })));
  expect(final.clarifications.at(-1)?.outcome).toBe("resolved");
  expect(request).toHaveBeenCalledTimes(4);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBe(config.GEMINI_API_KEY);
    expect(init?.redirect).toBe("error");
    expect(bodyOf(init).generationConfig).toMatchObject({ responseFormat: { text: { mimeType: "APPLICATION_JSON" } },
      thinkingConfig: { thinkingLevel: "LOW" } });
    const body = bodyOf(init);
    expect(Object.keys(body).sort()).toEqual(["contents", "generationConfig", "systemInstruction"]);
    expect(body.systemInstruction.parts).toEqual([{ text: expect.any(String) }]);
    expect(body.contents).toEqual([{ role: "user", parts: [{ text: expect.any(String) }] }]);
    expect(init?.headers).not.toHaveProperty("Authorization");
    expect(Object.keys(body.generationConfig).sort()).toEqual(["maxOutputTokens", "responseFormat", "thinkingConfig"]);
    expect(JSON.stringify(body.generationConfig.responseFormat.text.schema)).not.toMatch(/"minItems"|"maxItems"/);
  }
  const schema = (index: number) => bodyOf(request.mock.calls[index][1]).generationConfig.responseFormat.text.schema;
  expect(Object.keys(schema(0).properties)).toContain("title");
  expect(schema(0).properties.title).toMatchObject({ type: ["object", "null"],
    properties: { occurrence: { type: ["integer", "null"], minimum: 0 } } });
  expect(schema(0).properties.decisions.items.properties.evidence.items).toMatchObject({
    required: ["sourceId", "quote", "occurrence"], additionalProperties: false,
  });
  expect(Object.keys(schema(1).properties)).toEqual(["decisions"]);
  expect(Object.keys(schema(2).properties)).toEqual(["isProjectRequest", "decisions", "conflicts"]);
  expect(log.mock.calls.map(([line]) => JSON.parse(line))).toEqual(expect.arrayContaining([
    expect.objectContaining({ inputTokens: 300, outputTokens: 50, reasoningTokens: 10, cachedInputTokens: 22,
      requestBytes: expect.any(Number), estimatedInputTokens: expect.any(Number) }),
  ]));
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/PRIVATE_REASONING|fixture-key|fictional provider fixture/);
});

it("projects unsupported schema features recursively while retaining names and local validation", async () => {
  expect(geminiWireSchema({ type: "object", additionalProperties: false, properties: {
    pattern: { type: "string", pattern: "^x", minLength: 1 },
    nested: { anyOf: [{ type: "array", minItems: 1, items: { type: "number", minimum: 0, multipleOf: 2 } }] },
  } })).toEqual({ type: "object", additionalProperties: false, properties: {
    pattern: { type: "string" },
    nested: { anyOf: [{ type: "array", minItems: 1, items: { type: "number", minimum: 0 } }] },
  } });
  const bad = { ...websiteExtraction, decisions: [{ ...websiteExtraction.decisions[0], description: "x".repeat(10_000) }] };
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(gemini(bad));
  await expect(configuredProvider(config, request).extract(messages, signal())).rejects.toMatchObject({
    code: "invalid_model_response", validationCategory: "schema_constraints",
  });
});

it.each([
  ["malformed JSON", { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{" }] } }] }, "invalid_content_json"],
  ["missing candidates", {}, "invalid_envelope"],
  ["empty output", { candidates: [{ finishReason: "STOP" }] }, "empty_content"],
  ["unexpected finish", { candidates: [{ finishReason: "OTHER" }] }, "unexpected_finish"],
  ["truncation", { candidates: [{ finishReason: "MAX_TOKENS" }] }, "truncated_content"],
] as const)("classifies %s", async (_label, payload, validationCategory) => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(payload));
  await expect(configuredProvider(config, request).extract(messages, signal())).rejects.toMatchObject({
    code: "invalid_model_response", validationCategory,
  });
});

it.each([
  [Response.json({ promptFeedback: { blockReason: "SAFETY" } }), "provider_refusal"],
  [Response.json({ candidates: [{ finishReason: "RECITATION" }] }), "provider_refusal"],
  [new Response(null, { status: 401 }), "provider_authentication"],
  [new Response(null, { status: 403 }), "provider_access_denied"],
  [new Response(null, { status: 404 }), "provider_model_unavailable"],
  [Response.json({ error: { message: "location is not supported" } }, { status: 400 }), "provider_access_denied"],
  [Response.json({ error: { status: "INVALID_ARGUMENT",
    message: "The specified schema produces a constraint that has too many states for serving." } },
  { status: 400 }), "provider_schema_invalid"],
] as const)("stops on provider policy or configuration failures without switching", async (response, code) => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response);
  await expect(extractWithRetry(configuredProvider(withFallback, request), messages, signal())).rejects.toMatchObject({ code });
  expect(request).toHaveBeenCalledTimes(1);
});

it("defaults to Groq and requires an independently confirmed Gemini deployment", async () => {
  expect(providerStatus({ GROQ_API_KEY: "fixture" })).toEqual({ provider: "groq", analysisConfigured: true });
  expect(providerStatus({ LLM_PROVIDER: "openai", OPENAI_API_KEY: "fixture", OPENAI_MODEL: "gpt-4o-mini" }).analysisConfigured).toBe(true);
  const request = vi.fn<typeof fetch>();
  expect(() => configuredProvider({ LLM_PROVIDER: "gemini" }, request)).toThrow(/configure/);
  expect(() => configuredProvider({ ...config, GEMINI_ELIGIBILITY_CONFIRMED: "false" }, request)).toThrow(/unavailable/);
  expect(providerStatus({ ...config, GEMINI_ELIGIBILITY_CONFIRMED: "false" }).analysisConfigured).toBe(false);
  expect(providerDisplayName(withFallback)).toContain("GroqCloud");
  const secret = "a".repeat(64);
  expect(() => stateSigningSecret({ ...config, GEMINI_API_KEY: secret, BRIEFREADY_STATE_SECRET: secret, NODE_ENV: "production" }))
    .toThrow(/signing/);
  expect(request).not.toHaveBeenCalled();
});

it("reports an invalid Gemini model as unconfigured before any provider request", () => {
  const env = { ...config, GEMINI_MODEL: "models/gemini-3.5-flash-lite", NODE_ENV: "production",
    BRIEFREADY_STATE_SECRET: "a".repeat(64) };
  const request = vi.fn<typeof fetch>();
  expect(() => configuredProvider(env, request)).toThrow(/valid Gemini model/);
  expect(providerStatus(env)).toEqual({ provider: "gemini", analysisConfigured: false });
  expect(providerStatus({ ...env, GEMINI_MODEL: "gemini-3.5-flash-lite" }).analysisConfigured).toBe(true);
  expect(request).not.toHaveBeenCalled();
});

it.each([429, 502, 503])("switches once on eligible HTTP %s, including a known cooldown", async (status) => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status, headers: { "Retry-After": "12" } }))
    .mockResolvedValueOnce(groq(websiteExtraction));
  await expect(extractWithRetry(configuredProvider(withFallback, request), messages, signal())).resolves.toEqual(websiteExtraction);
  expect(request.mock.calls.map(([url]) => new URL(String(url)).hostname))
    .toEqual(["generativelanguage.googleapis.com", "api.groq.com"]);
});

it.each([
  { ...withFallback, LLM_FALLBACK_ENABLED: "false" },
  { ...withFallback, GROQ_API_KEY: "" },
])("keeps rate limits on Gemini when fallback is unavailable or disabled", async (env) => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 429 }));
  await expect(extractWithRetry(configuredProvider(env, request), messages, signal())).rejects.toMatchObject({ status: 429 });
  expect(request).toHaveBeenCalledTimes(1);
});

it("switches once on invalid output and enforces the attempt cap when both providers fail", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({}))
    .mockRejectedValueOnce(new TypeError("PRIVATE"));
  await expect(extractWithRetry(configuredProvider(withFallback, request), messages, signal())).rejects.toMatchObject({
    code: "provider_network",
  });
  expect(request).toHaveBeenCalledTimes(2);
});

it("distinguishes user cancellation from a stage timeout", async () => {
  const abort = new AbortController();
  const request = vi.fn<typeof fetch>().mockImplementationOnce(async () => {
    abort.abort();
    throw new Error();
  }).mockImplementationOnce(() => new Promise(() => {})).mockResolvedValueOnce(groq(websiteExtraction));
  const provider = configuredProvider(withFallback, request);
  await expect(extractWithRetry(provider, messages, abort.signal)).rejects.toMatchObject({ code: "provider_timeout" });
  expect(request).toHaveBeenCalledTimes(1);
  await expect(extractWithRetry(provider, messages, signal(), { firstTimeout: 1 })).resolves.toEqual(websiteExtraction);
  expect(request).toHaveBeenCalledTimes(3);
});

it("switches only the failed audit and reports the fallback on the signed API response", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(gemini(websiteExtraction))
    .mockResolvedValueOnce(new Response(null, { status: 429 })).mockImplementationOnce(async (_url, init) =>
      groq(await auditSupported(bodyOf(init).messages as AuditMessages)));
  const response = await apiFor(request, withFallback).analyse(post({ request: demoRequest }));
  expect(response.headers.get("x-briefready-fallback")).toBe("groq");
  const result = await parse(response);
  expect(result.deliverables.length).toBeGreaterThan(0);
  expect(result.clarifications).toEqual([]);
  expect(request).toHaveBeenCalledTimes(3);
  expect(bodyOf(request.mock.calls[2][1]).response_format.json_schema.name).toBe("briefready_semantic_audit");
});

it("preserves successful audit rows when a later audit-only batch fails", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(gemini(websiteExtraction))
    .mockImplementationOnce(async (url, init) => {
      const payload = await (await geminiAudit(url, init)).json();
      const { decisions } = JSON.parse(payload.candidates[0].content.parts[1].text);
      return gemini({ decisions: decisions.slice(0, 1) });
    }).mockResolvedValueOnce(new Response(null, { status: 502 })).mockImplementationOnce(geminiAudit);
  const api = apiFor(request);
  const initial = await parse(await api.analyse(post({ request: demoRequest })));
  const verified = initial.requirements.find(({ semanticAudit }) => semanticAudit?.availability === "completed")!;
  expect(initial.readiness.pendingVerification).toBeGreaterThan(0);
  expect(initial.questions.filter(({ requirementId }) =>
    initial.requirements.find(({ id }) => id === requirementId)?.semanticAudit?.availability === "unavailable" &&
    requirementId !== "decision-visual-style")).toEqual([]);
  const verify = (state: typeof initial) => api.clarify(post({ action: "verify", state: state.state,
    projectId: state.projectId, revisionId: state.revisionId, answerId: "request" }));
  const pending = await parse(await verify(initial));
  expect(pending.requirements.find(({ id }) => id === verified.id)).toEqual(verified);
  const complete = await parse(await verify(pending));
  expect(complete.readiness.pendingVerification).toBeUndefined();
  expect(complete.requirements.find(({ id }) => id === verified.id)).toEqual(verified);
  expect(request).toHaveBeenCalledTimes(4);
});

it("uses observed Gemini usage, scopes cooldowns independently and reads RetryInfo", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(50_000);
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    error: { details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "23.1s" }] },
  }, { status: 429, headers: { "Retry-After": "3" } })).mockResolvedValueOnce(groq(websiteExtraction))
    .mockResolvedValueOnce(Response.json({
      ...(await gemini(websiteExtraction).json()), usageMetadata: { promptTokenCount: 8_000, candidatesTokenCount: 500 },
    }));
  const env = { ...withFallback, GEMINI_INPUT_TOKENS_PER_MINUTE: "8000", GEMINI_QUOTA_SCOPE: "fixture-project" };
  const provider = configuredProvider(env, request);
  await expect(provider.extract(messages, signal())).rejects.toMatchObject({ retryAfter: 24 });
  await expect(provider.extract(messages, signal())).rejects.toMatchObject({ retryAfter: 24 });
  await expect(provider.crossProviderFallback!.extract(messages, signal())).resolves.toEqual(websiteExtraction);
  now.mockReturnValue(74_000);
  const rotated = configuredProvider({ ...env, GEMINI_API_KEY: "rotated-key" }, request);
  await expect(rotated.extract(messages, signal())).resolves.toEqual(websiteExtraction);
  await expect(provider.extract(messages, signal())).rejects.toMatchObject({ code: "provider_token_quota", retryAfter: 60 });
  expect(request).toHaveBeenCalledTimes(3);
});

it("coalesces concurrent identical API attempts and reserves the Gemini request budget across clients", async () => {
  let release!: (response: Response) => void;
  const request = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
  const api = apiFor(request, { ...config, GEMINI_REQUESTS_PER_MINUTE: "1" });
  const token = "a85b2e55-0beb-4d55-9966-24d777586477";
  const first = api.analyse(post({ request: demoRequest }, token));
  const duplicate = api.analyse(post({ request: demoRequest }, token));
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  expect((await api.analyse(post({ request: demoRequest }))).status).toBe(429);
  release(gemini(websiteExtraction));
  const [one, two] = await Promise.all([first, duplicate].map(async (result) => parse(await result)));
  expect(one.state).toBe(two.state);
  expect(one.readiness.pendingVerification).toBeGreaterThan(0);
  expect(request).toHaveBeenCalledTimes(1);
});

it("resets Gemini daily admission at Pacific midnight with minute reservations still active", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-01T06:59:59Z"));
  const request = vi.fn<typeof fetch>().mockImplementation(async () => gemini(websiteExtraction));
  const provider = configuredProvider({ ...config, GEMINI_REQUESTS_PER_DAY: "1" }, request);
  await provider.extract(messages, signal());
  await expect(provider.extract(messages, signal())).rejects.toMatchObject({ code: "provider_request_quota", retryAfter: 1 });
  now.mockReturnValue(Date.parse("2026-11-01T07:00:00Z"));
  await provider.extract(messages, signal());
  await expect(provider.extract(messages, signal())).rejects.toMatchObject({
    code: "provider_request_quota", retryAfter: 25 * 3600,
  });
  expect(request).toHaveBeenCalledTimes(2);
});

it("keeps extraction when both audit providers fail and omits an unknown cooldown", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(gemini(websiteExtraction))
    .mockRejectedValueOnce(new TypeError("PRIVATE"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  const response = await apiFor(request, withFallback).analyse(post({ request: demoRequest }));
  expect(response.headers.get("x-briefready-fallback")).toBe("groq");
  expect(response.headers.has("retry-after")).toBe(false);
  const result = await parse(response);
  expect(result.state.length).toBeGreaterThan(0);
  expect(result.readiness.pendingVerification).toBeGreaterThan(0);
  expect(result.deliverables).toEqual([]);
  expect(request).toHaveBeenCalledTimes(3);
});

it.each([
  ["generation_config.response_format.text.schema.properties.privateIdentifier", "provider_schema_invalid",
    "generationconfig.responseformat.text.schema.properties.*"],
  ["generationConfig.thinkingConfig.thinkingLevel", "provider_request_invalid", "generationconfig.thinkingconfig.thinkinglevel"],
  ["generationConfig.maxOutputTokens", "provider_request_invalid", "generationconfig.maxoutputtokens"],
] as const)("diagnoses a 400 field violation without leaking provider-controlled text, retrying or switching", async (field, code, safeField) => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    error: {
      code: 400, status: "INVALID_ARGUMENT", message: "Provider echo private-client-text and gemini-fixture-key",
      details: [{ "@type": "type.googleapis.com/google.rpc.BadRequest", fieldViolations: [
        { field, description: "private evidence and thought signature" },
        { field: "privateIdentifier" },
      ] }],
    },
  }, { status: 400 }));
  const response = await apiFor(request, withFallback).analyse(post({ request: "Build a portal. private-client-text" }));
  expect(await response.json()).toMatchObject({ error: { code, retryable: false } });
  expect(request).toHaveBeenCalledTimes(1);
  const line = String(log.mock.lastCall?.[0]);
  expect(line).not.toMatch(/privateIdentifier|private-client-text|gemini-fixture-key|private evidence|thought signature/);
  expect(JSON.parse(line)).toMatchObject({
    status: 400, category: code, operation: "analyse", retryCount: 0, model: "gemini-3.5-flash-lite",
    correlationId: expect.any(String),
    geminiError: { googleCode: 400, googleStatus: "INVALID_ARGUMENT", message: expect.any(String), fields: [safeField] },
    geminiRequest: { fields: ["systemInstruction", "contents", "generationConfig"],
      generationFields: ["responseFormat", "maxOutputTokens", "thinkingConfig"],
      schema: { bytes: expect.any(Number), nodes: expect.any(Number), maxDepth: expect.any(Number) } },
  });
});

it("distinguishes a Google API key rejection returned as HTTP 400", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    error: { status: "INVALID_ARGUMENT", details: [
      { "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" },
    ] },
  }, { status: 400 }));
  await expect(extractWithRetry(configuredProvider(withFallback, request), messages, signal())).rejects.toMatchObject({
    code: "provider_authentication", retryable: false,
  });
  expect(request).toHaveBeenCalledTimes(1);
});

it("uses native nullable types and literals, rejecting unresolved references instead of sending empty schemas", () => {
  expect(geminiWireSchema({ anyOf: [{ type: "integer", minimum: 0 }, { type: "null" }] }))
    .toEqual({ type: ["integer", "null"], minimum: 0 });
  expect(geminiWireSchema({ type: "string", const: "ready" })).toEqual({ type: "string", enum: ["ready"] });
  expect(() => geminiWireSchema({ properties: { item: { $ref: "#/$defs/private" } } }))
    .toThrow(/inline definitions/);
});

it("preserves the full extraction schema for offline compatibility checks", () => {
  const sdkSchema = geminiWireSchema(z.toJSONSchema(extractionSchema, { reused: "inline", cycles: "throw" }));
  const projected = z.fromJSONSchema(sdkSchema);
  expect(projected.safeParse(websiteExtraction).success).toBe(true);
  expect(projected.safeParse({ ...websiteExtraction, decisions: Array(41).fill(websiteExtraction.decisions[0]) }).success)
    .toBe(false);
  expect(projected.safeParse({ ...websiteExtraction, conflicts: [{ keys: ["page-count"], explanation: "Synthetic", evidence: [] }] }).success)
    .toBe(false);
  const span = { sourceId: "request", quote: "five-page website", occurrence: -1 };
  expect(projected.safeParse({ ...websiteExtraction, title: span }).success).toBe(false);
  expect(projected.safeParse({ ...websiteExtraction, title: { ...span, occurrence: null } }).success).toBe(true);
  expect(projected.safeParse({ ...websiteExtraction, title: { ...span, occurrence: 0 } }).success).toBe(true);
});

it("joins answer text across signed parts and discards thought text and signature-only parts", async () => {
  const answer = JSON.stringify(websiteExtraction);
  const middle = Math.floor(answer.length / 2);
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [
      { thought: true, text: "private-thought-fixture", thoughtSignature: "private-thought-signature" },
      { thoughtSignature: "private-metadata-signature" },
      { text: answer.slice(0, middle), thoughtSignature: "private-answer-signature" },
      { text: answer.slice(middle) },
    ] } }],
  }));
  await expect(configuredProvider(config, request).extract(messages, signal())).resolves.toEqual(websiteExtraction);
  expect(log).toHaveBeenCalledOnce();
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-thought|private-metadata|private-answer/);
});

it("stops on an INVALID_ARGUMENT without field details even when fallback is configured", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    error: { code: 400, status: "INVALID_ARGUMENT", message: "Request contains an invalid argument." },
  }, { status: 400 }));
  await expect(extractWithRetry(configuredProvider(withFallback, request), messages, signal())).rejects.toMatchObject({
    code: "provider_request_invalid", retryable: false,
  });
  expect(request).toHaveBeenCalledOnce();
  expect(JSON.parse(String(log.mock.lastCall?.[0]))).toMatchObject({
    retryCount: 0, geminiError: { googleStatus: "INVALID_ARGUMENT", googleCode: 400, fields: [] },
  });
});

it("projects array bounds independently for extraction, clarification and audit without mutating the originals", () => {
  const schemas = [
    [extractionSchema, ["isProjectRequest", "title", "summary", "decisions", "conflicts"]],
    [clarificationPatchSchema, ["isProjectRequest", "decisions", "conflicts"]],
    [auditResponseSchema, ["decisions"]],
  ] as const;
  for (const [contract, required] of schemas) {
    const original = z.toJSONSchema(contract, { reused: "inline", cycles: "throw" });
    const before = structuredClone(original);
    const bounded = geminiWireSchema(original);
    const projected = geminiWireSchema(original, "local-array-limits");
    expect(projected).toEqual(JSON.parse(JSON.stringify(bounded, (key, value) =>
      key === "minItems" || key === "maxItems" ? undefined : value)));
    expect(projected).toMatchObject({ type: "object", required, additionalProperties: false });
    expect(JSON.stringify(projected)).not.toMatch(/"minItems"|"maxItems"/);
    expect(JSON.stringify(bounded)).toContain('"maxItems"');
    expect(original).toEqual(before);
  }
});

it("retains native nullability and the original local extraction limits after array projection", async () => {
  const projected = z.fromJSONSchema(geminiWireSchema(
    z.toJSONSchema(extractionSchema, { reused: "inline", cycles: "throw" }), "local-array-limits",
  ));
  const base = websiteExtraction.decisions[0];
  const evidence = { sourceId: "request", quote: "five-page website", occurrence: null };
  const decision = { ...base, evidence: Array(4).fill(evidence) };
  const boundary = { ...websiteExtraction, title: null, decisions: Array(40).fill(decision) };
  expect(projected.safeParse(boundary).success).toBe(true);
  await expect(validatedCompletion(gemini(boundary), extractionSchema, { stage: "request" }, geminiCompletion))
    .resolves.toEqual(boundary);
  for (const payload of [
    { ...boundary, decisions: [...boundary.decisions, decision] },
    { ...boundary, decisions: [{ ...decision, evidence: [...decision.evidence, evidence] }] },
    { ...boundary, conflicts: [{ keys: [decision.key], explanation: "Synthetic", evidence: [evidence] }] },
  ]) {
    expect(projected.safeParse(payload).success).toBe(true);
    await expect(validatedCompletion(gemini(payload), extractionSchema, { stage: "request" }, geminiCompletion))
      .rejects.toMatchObject({ code: "invalid_model_response", validationCategory: "schema_constraints" });
  }

  const invalidEnum = { ...boundary, decisions: [{ ...decision, intent: "invented" }] };
  expect(projected.safeParse(invalidEnum).success).toBe(false);
  await expect(validatedCompletion(gemini(invalidEnum), extractionSchema, { stage: "request" }, geminiCompletion))
    .rejects.toMatchObject({ code: "invalid_model_response" });
});
