import { afterEach, expect, it, vi } from "vitest";
import { analysisSchema } from "../lib/models";
import { createApi } from "../lib/server/api";
import { extractionMessages } from "../lib/server/prompt";
import { configuredProvider, extractWithRetry } from "../lib/server/provider";
import { demoRequest, launchAnswer, launchExtraction, websiteExtraction } from "./fixtures";

const credentials = { GROQ_API_KEY: "private-test-key", GROQ_MODEL: "openai/gpt-oss-120b" };
const messages = extractionMessages([{ kind: "request", id: "request", text: demoRequest, questionId: null }]);
const signal = () => new AbortController().signal;
const completion = (content: unknown, finish_reason = "stop", reasoning?: string) => Response.json({
  choices: [{ finish_reason, message: { content, reasoning } }],
  usage: { prompt_tokens: 100, completion_tokens: 200, completion_tokens_details: { reasoning_tokens: 40 } },
});
const routeRequest = (body: unknown) => new Request("http://example.test/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const analysisRequest = () => routeRequest({ request: demoRequest });
function fixtureApi(transport: typeof fetch) {
  return createApi({ provider: (id) => configuredProvider(credentials, transport, id), secret: () => "fixture-state-secret", guard() {} });
}
function auditAll(_url: Parameters<typeof fetch>[0], options?: RequestInit) {
  const body = JSON.parse(String(options?.body));
  const { decisions } = JSON.parse(body.messages[1].content) as { decisions: { id: string }[] };
  return Promise.resolve(completion(JSON.stringify({ decisions: decisions.map(({ id }) => ({
    id, verdict: "supported", issue: "none", explanation: "Supported in this fixture.", evidence: [0],
  })) })));
}
const wire = JSON.stringify(websiteExtraction);

afterEach(() => vi.restoreAllMocks());

it.each([
  ["plain JSON", wire, undefined],
  ["outer BOM and whitespace", "\uFEFF \t" + wire + "\r\n", undefined],
  ["one JSON fence", "\uFEFF  ```JSON\r\n" + wire + "\r\n```  ", "json_fence"],
])("validates %s, preserving evidence and ignoring separate reasoning", async (_description, content, formatting) => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(completion(content, "stop", "private-reasoning"))
    .mockImplementationOnce(auditAll);
  const response = await fixtureApi(request).analyse(analysisRequest());
  expect(response.status).toBe(200);
  const result = analysisSchema.parse(await response.json());
  const first = result.deliverables[0].evidence[0];
  expect(result.sources[0].text.slice(first.start, first.end)).toBe(first.quote);
  expect(result.deliverables[0].requirementId).toBe("decision-page-count");
  expect(request).toHaveBeenCalledTimes(2);
  const event = JSON.parse(log.mock.calls[0][0]);
  expect(event).toMatchObject({
    stage: "validated", status: 200, finishReason: "stop", responseLength: content.length,
    inputTokens: 100, outputTokens: 200, reasoningTokens: 40, retryCount: 0,
  });
  expect(event.formatting).toBe(formatting);
  expect(log.mock.calls.flat().join(" ")).not.toMatch(/private-reasoning|private-test-key|five-page/);
});

it.each([
  ["invalid_envelope_json", "envelope_json", () => new Response("{bad-envelope")],
  ["invalid_envelope", "envelope_schema", () => Response.json({ output: { content: wire } })],
  ["invalid_envelope", "envelope_schema", () => completion([{ text: wire }])],
  ["invalid_content_json", "content_json", () => completion("{ private-bad-json")],
  ["invalid_content_json", "content_json", () => completion("Preamble\n```json\n" + wire + "\n```")],
  ["empty_content", "completion", () => completion("  ")],
  ["empty_content", "completion", () => completion(null, "stop", wire)],
  ["unexpected_finish", "completion", () => completion(wire, "private-finish")],
  ["missing_fields", "response_schema", () => completion(JSON.stringify({ ...websiteExtraction, conflicts: undefined }))],
  ["incorrect_field_types", "response_schema", () => completion(JSON.stringify({ ...websiteExtraction, isProjectRequest: "true" }))],
  ["schema_constraints", "response_schema", () => completion(JSON.stringify({ ...websiteExtraction, decisions: [
    { ...websiteExtraction.decisions[0], key: "private invalid key" },
  ] }))],
] as const)("classifies %s at %s after HTTP 200 and stops after one corrective attempt", async (validationCategory, stage, makeResponse) => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const request = vi.fn<typeof fetch>().mockImplementation(async () => makeResponse());
  const response = await fixtureApi(request).analyse(analysisRequest());
  expect(response.status).toBe(502);
  const body = await response.json();
  expect(body).toMatchObject({ error: { code: "invalid_model_response", message: expect.stringContaining("shorter request") } });
  expect(body).not.toHaveProperty("state");
  expect(body).not.toHaveProperty("readiness");
  expect(request).toHaveBeenCalledTimes(2);
  const diagnostics = log.mock.calls.map(([line]) => JSON.parse(line));
  expect(diagnostics).toMatchObject([0, 1].map((retryCount) => ({
    status: 200, category: "invalid_model_response", validationCategory, stage, retryCount,
  })));
  expect(JSON.stringify({ body, diagnostics })).not.toMatch(/private|five-page|choices/);
});

it("records length termination before parsing a truncated answer and makes no retry", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const request = vi.fn<typeof fetch>().mockResolvedValue(completion('{"isProjectRequest":', "length"));
  const response = await fixtureApi(request).analyse(analysisRequest());
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ error: { code: "provider_truncated", retryable: false } });
  expect(request).toHaveBeenCalledTimes(1);
  expect(JSON.parse(log.mock.lastCall![0])).toMatchObject({
    stage: "completion", finishReason: "length", status: 200, validationCategory: "truncated_content", responseLength: 20,
  });
});

it("separates output validation from an explicitly unsupported structured-output request", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: { code: "json_validate_failed", failed_generation: "private answer" } }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ error: { code: "unsupported_value", param: "response_format", message: "private detail" } }, { status: 400 }));
  const response = await fixtureApi(request).analyse(analysisRequest());
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ error: { code: "provider_structured_output_unsupported", retryable: false } });
  expect(request).toHaveBeenCalledTimes(2);
  expect(log.mock.calls.map(([line]) => JSON.parse(line))).toMatchObject([
    { status: 400, stage: "provider_http", validationCategory: "upstream_output_validation", structuredOutput: "strict", retryCount: 0 },
    { status: 400, stage: "provider_http", validationCategory: "unsupported_structured_output", structuredOutput: "best_effort", retryCount: 1 },
  ]);
  expect(log.mock.calls.flat().join(" ")).not.toContain("private");
});

it("reports an unsupported format on the initial call without attempting another model or format", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    error: { code: "unsupported_response_format", message: "private configuration" },
  }, { status: 400 }));
  const provider = configuredProvider(credentials, request);
  await expect(extractWithRetry(provider, messages, signal())).rejects.toMatchObject({
    code: "provider_structured_output_unsupported", retryable: false,
  });
  expect(request).toHaveBeenCalledTimes(1);
});

it("keeps evidence review open and readiness unconfirmed when the single audit hits a cooldown", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(completion(wire))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "17" } }));
  const api = fixtureApi(request);
  const response = await api.analyse(analysisRequest());
  expect(response.status).toBe(200);
  expect(response.headers.get("retry-after")).toBe("17");
  const result = analysisSchema.parse(await response.json());
  expect(result.deliverables).toEqual([]);
  expect(result.readiness.confirmed).toBe(0);
  expect(result.requirements.filter(({ semanticAudit }) => semanticAudit).map(({ semanticAudit }) => semanticAudit!.verdict))
    .toContain("not_verified");
  const cooldown = await api.analyse(analysisRequest());
  expect(cooldown.status).toBe(429);
  expect(request).toHaveBeenCalledTimes(2);
});

it("leaves the signed state usable after a malformed clarification exhausts its retry", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(completion(wire)).mockImplementationOnce(auditAll)
    .mockResolvedValueOnce(completion("{bad")).mockResolvedValueOnce(completion(null))
    .mockResolvedValueOnce(completion(JSON.stringify({
      isProjectRequest: launchExtraction.isProjectRequest, decisions: launchExtraction.decisions, conflicts: launchExtraction.conflicts,
    }))).mockImplementationOnce(auditAll);
  const api = fixtureApi(request);
  const initial = analysisSchema.parse(await (await api.analyse(analysisRequest())).json());
  const answer = () => routeRequest({ state: initial.state, questionId: "question-deadline-date", answer: launchAnswer });
  const failed = await api.clarify(answer());
  expect(failed.status).toBe(502);
  expect(await failed.json()).not.toHaveProperty("state");
  const retried = analysisSchema.parse(await (await api.clarify(answer())).json());
  expect(retried.projectId).toBe(initial.projectId);
  expect(retried.clarifications).toHaveLength(1);
  expect(retried.clarifications[0]).toMatchObject({ text: launchAnswer, outcome: "resolved" });
  expect(request).toHaveBeenCalledTimes(6);
});

it("allows a valid corrective response without creating work from an invented quotation", async () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const invented = {
    ...websiteExtraction.decisions[0], key: "unsupported-payment", category: "features", description: "Accept cryptocurrency payments",
    evidence: [{ sourceId: "request", quote: "Enable cryptocurrency payments", occurrence: null }],
  };
  const withInventedEvidence = { ...websiteExtraction, decisions: [...websiteExtraction.decisions, invented] };
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(completion('{"decisions":'))
    .mockResolvedValueOnce(completion(JSON.stringify(withInventedEvidence)))
    .mockImplementationOnce(auditAll);
  const response = await fixtureApi(request).analyse(analysisRequest());
  expect(response.status).toBe(200);
  const result = analysisSchema.parse(await response.json());
  expect(result.requirements.map(({ key }) => key)).not.toContain(invented.key);
  expect(result.brief.markdown).not.toContain("cryptocurrency");
  expect(request).toHaveBeenCalledTimes(3);
  expect(log.mock.calls.map(([line]) => JSON.parse(line))).toMatchObject([
    { operation: "analyse", stage: "content_json", validationCategory: "invalid_content_json", retryCount: 0, structuredOutput: "strict" },
    { operation: "analyse", stage: "validated", retryCount: 1, structuredOutput: "strict" },
    { operation: "audit", stage: "validated", retryCount: 0, structuredOutput: "strict" },
  ]);
});
