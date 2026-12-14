import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as analyse } from "../app/api/analyse/route";
import { POST as clarify } from "../app/api/clarify/route";
import { GET as health } from "../app/api/health/route";
import { analysisSchema, MAX_REQUEST } from "../lib/models";
import { createApi } from "../lib/server/api";
import { configuredProvider } from "../lib/server/provider";
import { providerStatus, stateSigningSecret } from "../lib/server/provider-config";
import { demoRequest, launchAnswer, launchExtraction, websiteExtraction } from "./fixtures";

const model = "openai/gpt-oss-120b";
const groq = { GROQ_API_KEY: "groq-test-key", GROQ_MODEL: model };
const groqEndpoint = "https://api.groq.com/openai/v1/chat/completions";
const upstream = (content: unknown, finish_reason = "stop") => Response.json({
  choices: [{ finish_reason, message: { content: JSON.stringify(content) } }],
});
const request = (body: unknown, path = "analyse") => new Request(`http://example.test/api/${path}`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const analyseRequest = () => request({ request: demoRequest });
const injectedApi = (fetchMock: typeof fetch) => createApi({
  provider: () => configuredProvider(groq, fetchMock),
  secret: () => stateSigningSecret(groq),
  guard: () => {},
  timeouts: { firstTimeout: 35, retryTimeout: 25 },
});
const payload = (call: Parameters<typeof fetch>) => JSON.parse(String(call[1]?.body));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Groq configuration and production routes", () => {
  it("uses Groq by default and only the selected provider credentials", async () => {
    expect(providerStatus({ OPENAI_API_KEY: "unused", OPENAI_MODEL: "unused" }))
      .toEqual({ provider: "groq", analysisConfigured: false });
    expect(() => configuredProvider({ LLM_PROVIDER: "invalid", ...groq })).toThrow(/selected AI provider/);
    expect(() => stateSigningSecret({ OPENAI_API_KEY: "wrong-provider" })).toThrow(/selected AI provider/);
    expect(stateSigningSecret({ ...groq, BRIEFREADY_STATE_SECRET: " stable-key " })).toBe("stable-key");

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => upstream(websiteExtraction));
    const api = createApi({
      provider: () => configuredProvider({ LLM_PROVIDER: "openai", OPENAI_API_KEY: "openai-test-key", OPENAI_MODEL: "gpt-4o-mini", ...groq }, fetchMock),
      secret: () => "fixture-secret", guard: () => {},
    });
    expect((await api.analyse(analyseRequest())).status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.openai.com/v1/chat/completions");
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer openai-test-key" });
    expect(payload(fetchMock.mock.calls[0])).toMatchObject({ model: "gpt-4o-mini", store: false, max_completion_tokens: 8500 });
  });

  it("reports the selected provider and configuration through health without exposing settings", async () => {
    vi.stubEnv("LLM_PROVIDER", undefined);
    vi.stubEnv("OPENAI_API_KEY", "private-openai-key");
    vi.stubEnv("GROQ_API_KEY", undefined);
    expect(await health().json()).toEqual({ status: "ok", provider: "groq", analysisConfigured: false });
    vi.stubEnv("GROQ_API_KEY", "private-groq-key");
    const response = health();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok", provider: "groq", analysisConfigured: true });
    vi.stubEnv("LLM_PROVIDER", "openai");
    vi.stubEnv("OPENAI_MODEL", "gpt-4o-mini");
    expect(await health().json()).toEqual({ status: "ok", provider: "openai", analysisConfigured: true });
  });

  it("blocks production analysis and clarification before upstream calls when signing is unconfigured", async () => {
    const secret = "ab".repeat(32);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LLM_PROVIDER", "groq");
    vi.stubEnv("GROQ_API_KEY", groq.GROQ_API_KEY);
    vi.stubEnv("OPENAI_API_KEY", secret);
    const upstreamFetch = vi.fn();
    vi.stubGlobal("fetch", upstreamFetch);

    for (const invalidSecret of [undefined, "short-test-secret", secret]) {
      vi.stubEnv("BRIEFREADY_STATE_SECRET", invalidSecret);
      expect(await health().json()).toEqual({ status: "ok", provider: "groq", analysisConfigured: false });
      for (const [handler, input] of [[analyse, analyseRequest()], [clarify, request({}, "clarify")]] as const) {
        const response = await handler(input);
        expect(response.status).toBe(503);
        expect(await response.json()).toMatchObject({ error: { code: "signing_unconfigured" } });
      }
    }
    expect(upstreamFetch).not.toHaveBeenCalled();

    vi.stubEnv("BRIEFREADY_STATE_SECRET", "cd".repeat(32));
    expect(await health().json()).toEqual({ status: "ok", provider: "groq", analysisConfigured: true });
  });

  it("analyses and clarifies through the real route exports using the selected Groq key", async () => {
    vi.stubEnv("LLM_PROVIDER", undefined);
    vi.stubEnv("GROQ_API_KEY", groq.GROQ_API_KEY);
    vi.stubEnv("GROQ_MODEL", undefined);
    vi.stubEnv("BRIEFREADY_STATE_SECRET", undefined);
    const supportedAudit: typeof fetch = async (_url, options) => {
      const { messages } = JSON.parse(String(options?.body));
      const { decisions } = JSON.parse(messages[1].content) as { decisions: { id: string }[] };
      return upstream({ decisions: decisions.map(({ id }) => ({
        id, verdict: "supported", issue: "none", explanation: "Supported by the fixture.", evidence: [0],
      })) });
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => upstream(websiteExtraction))
      .mockImplementationOnce(supportedAudit)
      .mockImplementationOnce(async () => upstream({
        isProjectRequest: launchExtraction.isProjectRequest, decisions: launchExtraction.decisions, conflicts: launchExtraction.conflicts,
      }))
      .mockImplementationOnce(supportedAudit);
    vi.stubGlobal("fetch", fetchMock);

    const result = analysisSchema.parse(await (await analyse(analyseRequest())).json());
    const initial = payload(fetchMock.mock.calls[0]);
    expect(initial).toMatchObject({
      model, max_completion_tokens: 3000, reasoning_effort: "low", include_reasoning: false,
      response_format: { type: "json_schema", json_schema: { strict: true } },
    });
    expect(initial).not.toHaveProperty("store");
    expect(initial).not.toHaveProperty("tools");
    expect(initial).not.toHaveProperty("reasoning_format");
    const schema = initial.response_format.json_schema.schema;
    expect(schema).toMatchObject({
      type: "object", additionalProperties: false,
      required: ["isProjectRequest", "title", "summary", "decisions", "conflicts"],
      properties: { decisions: { items: { required: [
        "key", "category", "description", "status", "intent", "evidence", "explanation", "needsReview", "question",
      ], additionalProperties: false } } },
    });
    expect(JSON.stringify(schema)).not.toMatch(/"\$schema"|"pattern"|"minLength"|"maxLength"|"minItems"|"maxItems"|"minimum"|"maximum"/);
    expect(result.deliverables[0].evidence[0]).toMatchObject({ sourceId: "request", quote: "five-page website", start: 9, end: 26 });

    const updated = analysisSchema.parse(await (await clarify(request({
      state: result.state, questionId: "question-deadline-date", answer: launchAnswer,
    }, "clarify"))).json());
    expect(updated.sources[0].text).toBe(demoRequest);
    expect(updated.clarifications[0]).toMatchObject({ outcome: "resolved", text: launchAnswer });
    expect(updated.requirements.find((row) => row.key === "deadline-date")?.evidence[0].sourceId).toBe("answer-1");
    expect(payload(fetchMock.mock.calls[2]).max_completion_tokens).toBe(2000);
    expect([1, 3].map((index) => payload(fetchMock.mock.calls[index]).response_format.json_schema.name))
      .toEqual(["briefready_semantic_audit", "briefready_semantic_audit"]);
    const context = JSON.parse(payload(fetchMock.mock.calls[2]).messages[1].content);
    expect(context.sources).toEqual([{ id: "request", text: demoRequest }, { id: "answer-1", text: launchAnswer }]);
    expect(context.clarificationContext.prior[0].evidence[0]).toEqual({ sourceId: "request", quote: "five-page website", occurrence: null });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const [url, options] of fetchMock.mock.calls) {
      expect(url).toBe(groqEndpoint);
      expect(options?.headers).toMatchObject({ Authorization: "Bearer groq-test-key" });
    }
  });

  it("provides a larger bounded completion for long analysis input", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => upstream(websiteExtraction));
    const response = await injectedApi(fetchMock).analyse(request({ request: demoRequest.padEnd(MAX_REQUEST, " ") }));
    expect(response.status).toBe(200);
    expect(payload(fetchMock.mock.calls[0]).max_completion_tokens).toBe(4600);
    const audit = payload(fetchMock.mock.calls[1]);
    expect(audit.max_completion_tokens).toBe(600 + JSON.parse(audit.messages[1].content).decisions.length * 140);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("Groq failure handling", () => {
  it("propagates a safe quota delay without retrying or disclosing Groq's response", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("private Groq quota details", {
      status: 429, headers: { "Retry-After": "23" },
    }));
    const response = await injectedApi(fetchMock).analyse(analyseRequest());
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("23");
    const body = await response.json();
    expect(body.error).toMatchObject({ code: "provider_rate_limit", retryable: true });
    expect(JSON.stringify(body)).not.toContain("private Groq");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 404])("redacts a Groq configuration failure (%i)", async (status) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("private Groq credential", { status }));
    const response = await injectedApi(fetchMock).analyse(analyseRequest());
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error).toMatchObject({ code: "provider_configuration", retryable: false });
    expect(JSON.stringify(body)).not.toContain("private Groq");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    () => new Response("private size detail", { status: 413 }),
    () => Response.json({ error: { code: "context_length_exceeded" } }, { status: 400 }),
  ])("returns an actionable token-limit error in one attempt", async (makeResponse) => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => makeResponse());
    const response = await injectedApi(fetchMock).analyse(analyseRequest());
    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatchObject({ code: "provider_token_limit", retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("distinguishes truncated output from a context limit without retrying", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(upstream(null, "length"));
    const response = await injectedApi(fetchMock).analyse(analyseRequest());
    expect(await response.json()).toMatchObject({ error: { code: "provider_truncated", retryable: false } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("recovers when Groq rejects strict output and the alternate response validates", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { code: "json_validate_failed" } }, { status: 400 }))
      .mockResolvedValueOnce(upstream(websiteExtraction))
      .mockResolvedValueOnce(upstream({ decisions: [] }));
    const response = await injectedApi(fetchMock).analyse(analyseRequest());
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.map((call) => payload(call).response_format.json_schema.strict)).toEqual([true, false, true]);
  });

  it("retries invalid Groq output once and still applies the original Zod validation", async () => {
    const badKey = { ...websiteExtraction, decisions: [{ ...websiteExtraction.decisions[0], key: "invalid key" }] };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { code: "json_validate_failed" } }, { status: 400 }))
      .mockResolvedValueOnce(upstream(badKey));
    const response = await injectedApi(fetchMock).analyse(analyseRequest());
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("invalid_model_response");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uses at most two Groq calls when the transport times out", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(() => new Promise(() => {}));
    const response = await injectedApi(fetchMock).analyse(analyseRequest());
    expect(response.status).toBe(504);
    expect((await response.json()).error.code).toBe("provider_timeout");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every(([, options]) => options?.signal?.aborted)).toBe(true);
  });
});
