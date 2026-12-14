import { afterEach, expect, it, vi } from "vitest";
import { extractionMessages } from "../lib/server/prompt";
import { configuredProvider, extractWithRetry } from "../lib/server/provider";
import { retryAfterSeconds } from "../lib/retry-after";
import { rateLimits } from "../lib/server/provider-diagnostics";
import { demoRequest, websiteExtraction } from "./fixtures";

const primary = "openai/gpt-oss-120b";
const fallback = "openai/gpt-oss-20b";
const credentials = { GROQ_API_KEY: "secret-sentinel", GROQ_MODEL: primary };
const messages = extractionMessages([{ id: "request", kind: "request", questionId: null, text: demoRequest }]);
const signal = () => new AbortController().signal;
const success = () => Response.json({
  choices: [{ finish_reason: "stop", message: { content: JSON.stringify(websiteExtraction) } }],
  usage: { prompt_tokens: 305, completion_tokens: 101, prompt_tokens_details: { cached_tokens: 200 } },
});
const models = (calls: Parameters<typeof fetch>[]) => calls.map(([, init]) => JSON.parse(String(init?.body)).model);

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("parses short and long cooldowns, HTTP dates and Groq durations", () => {
  expect(retryAfterSeconds("2")).toBe(2);
  expect(retryAfterSeconds("529")).toBe(529);
  expect(retryAfterSeconds("Sat, 12 Dec 2026 12:09:00 GMT", Date.UTC(2026, 11, 12, 12))).toBe(540);
  expect(retryAfterSeconds("12.5")).toBeUndefined();
  expect(rateLimits(new Headers({
    "x-ratelimit-remaining-tokens": "0", "x-ratelimit-reset-tokens": "2m59.56s",
    "x-ratelimit-reset-requests": "malformed", "x-ratelimit-limit-requests": "private",
  }), true)).toMatchObject({ remainingTokens: 0, resetTokensSeconds: 180, resetRequestsSeconds: undefined, limitRequests: undefined });
});

it.each([2, 529])("suppresses another fetch during a %s-second quota cooldown", async (seconds) => {
  vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": String(seconds) } }))
    .mockResolvedValueOnce(success());
  const provider = () => configuredProvider({ ...credentials, GROQ_FALLBACK_MODEL: fallback }, request);
  await expect(extractWithRetry(provider(), messages, signal())).rejects.toMatchObject({ retryAfter: seconds });
  await expect(extractWithRetry(provider(), messages, signal())).rejects.toMatchObject({ retryAfter: seconds });
  expect(models(request.mock.calls)).toEqual([primary]);
  vi.mocked(Date.now).mockReturnValue(1_000_000 + seconds * 1_000);
  await expect(extractWithRetry(provider(), messages, signal())).resolves.toEqual(websiteExtraction);
});

it.each([
  [new Headers(), "provider_rate_limit", undefined],
  [new Headers({ "Retry-After": "invalid", "x-ratelimit-remaining-tokens": "0", "x-ratelimit-reset-tokens": "7.66s" }), "provider_token_quota", 8],
  [new Headers({ "x-ratelimit-remaining-requests": "0", "x-ratelimit-reset-requests": "2m59.56s" }), "provider_request_quota", 180],
] as const)("handles missing and partial quota diagnostics", async (headers, code, retryAfter) => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429, headers }));
  await expect(extractWithRetry(configuredProvider(credentials, request), messages, signal())).rejects.toMatchObject({ code, retryAfter });
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([false, true])("uses the second attempt for the selected fallback policy (%s)", async (enabled) => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(success());
  const provider = configuredProvider({ ...credentials, GROQ_FALLBACK_MODEL: enabled ? fallback : undefined }, request);
  await expect(extractWithRetry(provider, messages, signal())).resolves.toEqual(websiteExtraction);
  expect(models(request.mock.calls)).toEqual([primary, enabled ? fallback : primary]);
});

it.each([401, 403, 404, 413, 429, 503])("avoids fallback on HTTP %s with an explicit cooldown on 503", async (status) => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, {
    status, headers: status === 503 ? { "Retry-After": "3" } : {},
  }));
  await expect(extractWithRetry(configuredProvider({ ...credentials, GROQ_FALLBACK_MODEL: fallback }, request), messages, signal())).rejects.toThrow();
  expect(models(request.mock.calls)).toEqual([primary]);
});

it("stops when both models fail and emits only allowlisted diagnostics", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const request = vi.fn<typeof fetch>()
    .mockRejectedValueOnce(new Error("private network detail"))
    .mockResolvedValueOnce(new Response("private upstream body", { status: 502, headers: {
      "x-ratelimit-remaining-tokens": "12", "x-ratelimit-reset-tokens": "private reset value",
    } }));
  const provider = configuredProvider({ ...credentials, GROQ_FALLBACK_MODEL: fallback }, request, "test-correlation");
  await expect(extractWithRetry(provider, messages, signal())).rejects.toMatchObject({ code: "provider_failure" });
  expect(models(request.mock.calls)).toEqual([primary, fallback]);
  const diagnostics = log.mock.calls.map(([line]) => JSON.parse(line));
  expect(diagnostics).toMatchObject([
    { correlationId: "test-correlation", category: "provider_network", retryCount: 0, model: primary },
    { correlationId: "test-correlation", category: "provider_failure", retryCount: 1, status: 502,
      fallbackOutcome: "provider_failure", rateLimits: { remainingTokens: 12 }, model: fallback },
  ]);
  expect(JSON.stringify(diagnostics)).not.toMatch(/private|secret-sentinel|Authorization|five-page/);
  request.mockResolvedValueOnce(success());
  await extractWithRetry(provider, messages, signal());
  expect(JSON.parse(log.mock.lastCall![0])).toMatchObject({ inputTokens: 305, outputTokens: 101, cachedInputTokens: 200 });
});
