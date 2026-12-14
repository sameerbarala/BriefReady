import { afterEach, expect, it, vi } from "vitest";
import { redundantActionAliases } from "../lib/action-reconciliation";
import { applyPermissionCorrection, deriveAnalysis, initialSnapshot } from "../lib/analysis";
import { exactSpan } from "../lib/coverage";
import { analysisSchema, type Source } from "../lib/models";
import { reconcileVerifiedDecisions } from "../lib/reconciliation";
import { createApi } from "../lib/server/api";
import { extractionMessages } from "../lib/server/prompt";
import { auditSnapshot } from "../lib/server/semantic-audit";
import { groqProvider } from "../lib/server/provider";
import { adminCorrection, channelCorrection, disputedExtraction, disputedInventory, recipientCorrection } from "./clarification105-fixture";
import { auditSupported } from "./dependency-fixtures";
import { decision, demoRequest, extraction, launchAnswer, quote, websiteExtraction } from "./fixtures";

const model = "openai/gpt-oss-120b";
const headers = { "content-type": "application/json" };
const post = (body: unknown, attempt?: string) => new Request("http://localhost/api", {
  method: "POST", headers: { ...headers, ...(attempt && { "X-BriefReady-Attempt": attempt }) }, body: JSON.stringify(body),
});
const source = (text: string): Source => ({ id: "request", kind: "request", questionId: null, text });
const upstream = (payload: unknown, responseHeaders?: HeadersInit) => Response.json({
  choices: [{ finish_reason: "stop", message: { content: JSON.stringify(payload) } }],
}, { headers: responseHeaders });
const quota = (tokens: string, reset = "37s") => ({
  "x-ratelimit-remaining-tokens": tokens, "x-ratelimit-reset-tokens": reset,
  "x-ratelimit-remaining-requests": "998",
});
const settings = { guard() {}, secret: () => "fixture-only-106" };
const apiFor = (request: typeof fetch) => createApi({
  ...settings, provider: () => groqProvider("fixture-106", model, request),
});
const result = async (response: Response) => analysisSchema.parse(await response.json());

afterEach(() => vi.restoreAllMocks());

it("reproduces strict 400, truncated 200 at 2,000 tokens, and subsequent 429 with the same signed state", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(upstream(websiteExtraction))
    .mockImplementationOnce(async (_url, opts) => upstream(await auditSupported(JSON.parse(String(opts?.body)).messages)))
    .mockResolvedValueOnce(Response.json({ error: { code: "json_validate_failed", message: "private" } }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({
      choices: [{ finish_reason: "length", message: { content: "{".padEnd(7593, "x") } }],
      usage: { prompt_tokens: 2223, completion_tokens: 2000 },
    }))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { ...quota("3137"), "Retry-After": "8" } }));
  const api = apiFor(request);
  const initial = await result(await api.analyse(post({ request: demoRequest })));
  const answer = { state: initial.state, questionId: "question-deadline-date", answer: launchAnswer };
  const truncated = await api.clarify(post(answer));
  expect(truncated.status).toBe(422);
  expect(await truncated.json()).toEqual({ error: expect.objectContaining({ code: "provider_truncated" }) });
  expect(request).toHaveBeenCalledTimes(4);
  const patches = request.mock.calls.slice(2).map(([, opts]) => JSON.parse(String(opts!.body)));
  expect(patches.map(({ max_completion_tokens, response_format }) => [max_completion_tokens, response_format.json_schema.strict]))
    .toEqual([[2000, true], [2000, false]]);
  expect(patches[0].response_format.json_schema.schema).toMatchObject({
    additionalProperties: false, required: ["isProjectRequest", "decisions", "conflicts"],
  });
  expect(patches[0].response_format.json_schema.schema.properties).not.toHaveProperty("title");
  expect(initial.clarifications).toHaveLength(0);
  const limited = await api.clarify(post(answer));
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBe("8");
  expect((await limited.json()).error.code).toBe("provider_rate_limit");
  expect(request).toHaveBeenCalledTimes(5);
});

it("preserves extraction, gates identical and subsequent stages, and retries only the initial audit after reset", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(upstream(websiteExtraction, quota("100")))
    .mockImplementationOnce(async (_url, opts) => upstream(await auditSupported(JSON.parse(String(opts?.body)).messages)));
  const api = apiFor(request);
  const response = await api.analyse(post({ request: demoRequest }));
  expect(response.headers.get("retry-after")).toBe("37");
  const pending = await result(response);
  expect(pending.deliverables).toEqual([]);
  expect(pending.requirements.some(({ semanticAudit }) => semanticAudit?.availability === "unavailable")).toBe(true);
  expect((await api.analyse(post({ request: demoRequest + " " }))).status).toBe(429);
  const verify = { action: "verify", state: pending.state, projectId: pending.projectId,
    revisionId: pending.revisionId, answerId: "request" };
  const early = await api.clarify(post(verify));
  expect(early.headers.get("retry-after")).toBe("37");
  expect((await result(early)).revisionId).toBe(pending.revisionId);
  expect(request).toHaveBeenCalledTimes(1);
  now.mockReturnValue(1_037_000);
  const verified = await result(await api.clarify(post(verify)));
  expect(verified.projectId).toBe(pending.projectId);
  expect(verified.clarifications).toEqual([]);
  expect(verified.deliverables.length).toBeGreaterThan(0);
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(request.mock.calls[1][1]?.body)).response_format.json_schema.name)
    .toBe("briefready_semantic_audit");
  expect((await api.clarify(post({ ...verify, state: verified.state, revisionId: verified.revisionId }))).status).toBe(409);
});

it("shares only a concurrent identical attempt and reserves the observed token budget across requests", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(upstream(websiteExtraction, quota("6500")));
  let release!: (response: Response) => void;
  request.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
  const provider = groqProvider("fixture", model, request);
  const messages = extractionMessages([source(demoRequest)]);
  const signal = new AbortController().signal;
  await provider.extract(messages, signal);
  const pending = provider.extract(messages, signal);
  await expect(provider.extract(messages, signal)).rejects.toMatchObject({ status: 429, retryAfter: undefined });
  release(upstream(websiteExtraction));
  await pending;
  expect(request).toHaveBeenCalledTimes(2);

  const id = "a85b2e55-0beb-4d55-9966-24d777586477";
  const extract = vi.fn(async () => websiteExtraction);
  let finish!: () => void;
  const wait = new Promise<void>((resolve) => { finish = resolve; });
  const audit = vi.fn(async (messages: Parameters<typeof auditSupported>[0]) => { await wait; return auditSupported(messages); });
  const api = createApi({ ...settings, provider: () => ({ extract, audit }) });
  const [a, b] = [api.analyse(post({ request: demoRequest }, id)), api.analyse(post({ request: demoRequest }, id))];
  await vi.waitFor(() => expect(audit).toHaveBeenCalledTimes(1));
  finish();
  const [left, right] = await Promise.all([a, b].map(async (entry) => result(await entry)));
  expect(left.state).toBe(right.state);
  expect(extract).toHaveBeenCalledTimes(1);
  expect(audit).toHaveBeenCalledTimes(1);
  const [x, y] = await Promise.all([api.analyse(post({ request: demoRequest })), api.analyse(post({ request: demoRequest }))]);
  expect((await result(x)).projectId).not.toBe((await result(y)).projectId);
});

it("dispatches when remaining tokens have an invalid reset and omits a fabricated retry time", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(upstream(websiteExtraction, quota("0", "next week")))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: quota("0", "7seconds") }));
  const provider = groqProvider("fixture", model, request);
  const messages = extractionMessages([source(demoRequest)]);
  const signal = new AbortController().signal;
  await provider.extract(messages, signal);
  await expect(provider.extract(messages, signal)).rejects.toMatchObject({ code: "provider_token_quota", retryAfter: undefined });
  expect(request).toHaveBeenCalledTimes(2);
});

it.each([[/budget/i, "Use ₹60,000."], [/delivery/i, "Use 20 February 2027."]] as const)(
  "selects an exact existing %s alternative and retains separate conflicts without another provider call", async (topic, answer) => {
    const extract = vi.fn(async () => disputedExtraction);
    const audit = vi.fn(auditSupported);
    const api = createApi({ ...settings, provider: () => ({ extract, audit }) });
    const initial = await result(await api.analyse(post({ request: disputedInventory })));
    const question = initial.questions.find(({ status, text }) => status === "open" && topic.test(text))!;
    const next = await result(await api.clarify(post({ state: initial.state, questionId: question.id, answer })));
    expect(next.conflicts).toEqual(initial.conflicts.filter(({ requirementIds }) => !requirementIds.includes(question.requirementId)));
    expect(next.clarifications).toEqual([expect.objectContaining({ outcome: "resolved", text: answer })]);
    expect(next.requirements.find(({ id }) => id === question.requirementId)?.semanticAudit)
      .toMatchObject({ verdict: "supported", availability: "deterministic" });
    expect(extract).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledTimes(1);
  },
);

it("consolidates exact distinct spans for the same action and keeps scoped and different actions", async () => {
  const texts = ["Allow staff to add products", "Staff can add products", "Allow staff to update products",
    "Staff can update products", "Staff can edit products", "Staff can add products in the archive"];
  const rows = texts.map((text, i) => decision(`action-${i}`, "features", text, text, i === 1 ? { evidence: [quote(text, "request", 0)] } : {}));
  const initial = initialSnapshot(extraction(rows), source(texts.join(". ") + "."));
  const audited = await auditSnapshot(initial, { extract: vi.fn(), audit: auditSupported }, new AbortController().signal);
  const state = reconcileVerifiedDecisions(audited);
  const result = deriveAnalysis(state);
  expect(result.requirements.find(({ id }) => id === "decision-action-0")?.evidence.map(({ quote }) => quote)).toEqual(texts.slice(0, 2));
  expect(result.requirements.find(({ id }) => id === "decision-action-2")?.evidence.map(({ quote }) => quote)).toEqual(texts.slice(2, 4));
  expect(result.aliases).toEqual(expect.arrayContaining([
    { formerId: "decision-action-1", decisionId: "decision-action-0" },
    { formerId: "decision-action-3", decisionId: "decision-action-2" },
  ]));
  expect(result.requirements.map(({ description }) => description)).toEqual(expect.arrayContaining(texts.slice(4)));
  expect(result.deliverables.filter(({ description }) => /add products$/i.test(description))).toHaveLength(1);
});

it("keeps optional and future clauses out of current risks and retires a separate obsolete permission alias", () => {
  const text = disputedInventory + " Barcode scanning is explicitly optional for the first release. Supplier management may be added the next year.";
  const original = source(text);
  const before = initialSnapshot(extraction([...disputedExtraction.decisions,
    decision("barcode-soft", "features", "Barcode scanning", "Barcode scanning", { status: "unclear" }),
    decision("supplier-soft", "features", "Supplier management", "Supplier management", { status: "unclear" }),
  ]), original);
  const permission = before.conflicts.find(({ id }) => id.startsWith("conflict-request-permission"))!;
  const target = before.requirements.find(({ id }) => id === permission.requirementIds[0])!;
  const duplicate = { ...target, key: "obsolete", id: "decision-obsolete", description: "Allow staff to delete products",
    evidence: [exactSpan(original, "Staff can delete products", text.lastIndexOf("Staff can delete products"))!],
    intent: "required" as const, status: "unclear" as const };
  before.requirements.push(duplicate);
  const question = deriveAnalysis(before).questions.find(({ text }) => /who should be allowed.*delete products/i.test(text))!;
  expect(question).toBeDefined();
  const answered = applyPermissionCorrection(before, {
    id: "answer-1", kind: "clarification", questionId: question.id, text: adminCorrection,
  }, question)!;
  const final = deriveAnalysis(answered);
  expect(final.requirements.find(({ id }) => id === duplicate.id)).toBeUndefined();
  expect(final.aliases).toContainEqual({ formerId: duplicate.id, decisionId: question.requirementId });
  expect(final.requirements.find(({ id }) => id === question.requirementId)?.evidence).toContainEqual(expect.objectContaining({
    sourceId: original.id, start: duplicate.evidence[0].start, end: duplicate.evidence[0].end, quote: duplicate.evidence[0].quote,
  }));
  expect(final.requirements.filter(({ intent }) => intent === "optional" || intent === "future"))
    .toEqual(expect.arrayContaining([
      expect.objectContaining({ status: "confirmed", intent: "optional" }),
      expect.objectContaining({ status: "confirmed", intent: "future" }),
    ]));
  expect(final.questions.filter(({ text }) => /barcode|supplier management/i.test(text))).toEqual([]);
  expect(final.deliverables.filter(({ description }) => /barcode|supplier management/i.test(description))).toEqual([]);
  expect(final.brief.markdown).toContain("## Optional features");
  expect(final.brief.markdown).toContain("## Future scope");
});

it.each([
  [/At what stock level/i, "Send a low-stock alert when stock is at or below 10 units.", "deterministic", 1],
  [/Which users should receive/i, recipientCorrection, "completed", 2],
  [/How should low-stock alerts/i, channelCorrection, "completed", 2],
] as const)("locally prepares a grounded patch for %s with %s verification", async (topic, answer, availability, expectedAudits) => {
  const extract = vi.fn(async () => disputedExtraction);
  const audit = vi.fn(auditSupported);
  const api = createApi({ ...settings, provider: () => ({ extract, audit }) });
  const initial = await result(await api.analyse(post({ request: disputedInventory })));
  const question = initial.questions.find(({ status, text }) => status === "open" && topic.test(text))!;
  const next = await result(await api.clarify(post({ state: initial.state, questionId: question.id, answer })));
  expect(next.conflicts).toEqual(initial.conflicts);
  expect(next.clarifications).toEqual([expect.objectContaining({ outcome: "resolved", text: answer })]);
  expect(next.requirements.find(({ id }) => id === question.requirementId)).toMatchObject({
    status: "confirmed", semanticAudit: expect.objectContaining({ availability, verdict: "supported" }),
    evidence: [expect.objectContaining({ sourceId: "answer-1", quote: answer })],
  });
  expect(extract).toHaveBeenCalledTimes(1);
  expect(audit).toHaveBeenCalledTimes(expectedAudits);
});

it("keeps a separate grant when a short matching quote has trailing scope", () => {
  const first = "Allow staff to add products";
  const second = "Staff can add products";
  const input = source(`${first}. ${second}, for discontinued catalogues.`);
  const initial = initialSnapshot(extraction([
    decision("general", "features", first, first),
    decision("limited", "features", second, second),
  ]), input);
  const rows = initial.requirements.filter(({ key }) => key === "general" || key === "limited");
  expect(rows).toHaveLength(2);
  expect(redundantActionAliases(rows, rows, [input], new Set())).toEqual(new Map());
});
