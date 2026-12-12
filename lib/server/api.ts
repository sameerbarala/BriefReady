import { isEquivalentCommitment } from "../commitments";
import { randomUUID } from "node:crypto";
import { conflictChoices, resolveConflict, revisableDecisions } from "../conflict-resolution";
import { reconcileVerifiedDecisions } from "../reconciliation";
import { z } from "zod";
import { applyClarification, deriveAnalysis, initialSnapshot, type AnalysisSnapshot } from "../analysis";
import {
  clarificationInputSchema, conflictActionSchema, MAX_ANSWER, MAX_CLARIFICATIONS, MAX_REQUEST, projectRequestSchema, type Source,
} from "../models";
import { AppError } from "./errors";
import { extractionMessages } from "./prompt";
import { configuredProvider, extractWithRetry, type ModelProvider } from "./provider";
import { stateSigningSecret } from "./provider-config";
import { auditSnapshot } from "./semantic-audit";
import { openState, revisionId, sealState, stateExpiry } from "./state";

const maxBytes = 336_000;
const uncacheable = { "Cache-Control": "no-store" };

function makeLocalLimiter(limit = 12, windowMs = 60_000) {
  const entries = new Map<string, { count: number; until: number }>();
  return (key: string, now = Date.now()) => {
    for (const [entryKey, entry] of entries) if (entry.until <= now) entries.delete(entryKey);
    const current = entries.get(key);
    if (current) {
      current.count += 1;
      return current.count <= limit;
    }
    if (entries.size >= 2048) return false;
    entries.set(key, { count: 1, until: now + windowMs });
    return true;
  };
}

const withinIpLimit = makeLocalLimiter();
const withinProcessLimit = makeLocalLimiter(90);
const invalidJson = () => new AppError("invalid_json", 400, "Send a valid JSON request.");
const tooLarge = () => new AppError("body_too_large", 413, "This submission is too large.");

async function parseBody(request: Request, cap: number) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new AppError("unsupported_media_type", 415, "Send the request as JSON.");
  }
  if (Number(request.headers.get("content-length")) > cap) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw invalidJson();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > cap) throw tooLarge();
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode()) as unknown;
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    if (error instanceof AppError) throw error;
    throw invalidJson();
  } finally {
    reader.releaseLock();
  }
}

function validated<T>(schema: z.ZodType<T>, value: unknown, message: string) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError("validation_failed", 400, message);
  return parsed.data;
}

function guard(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") throw new AppError("cross_site_request", 403, "Use the BriefReady workspace to send this request.");
  // Vercel injects this header. Outside Vercel, use a shared anonymous bucket.
  const key = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for")?.slice(0, 128) ?? "anonymous" : "anonymous";
  if (!withinIpLimit(key) || !withinProcessLimit("all")) {
    throw new AppError("too_many_requests", 429, "Too many requests in a short period. Wait a minute and retry.", true);
  }
}

interface Dependencies {
  provider: () => ModelProvider;
  secret: () => string;
  guard: (request: Request) => void;
  timeouts?: { firstTimeout: number; retryTimeout: number };
}

const live: Dependencies = { provider: configuredProvider, secret: stateSigningSecret, guard };

export function createApi(dependencies: Dependencies = live) {
  function route(action: (request: Request, secret: string) => Promise<AnalysisSnapshot | { unchanged: true }>) {
    return async (request: Request) => {
      try {
        dependencies.guard(request);
        const secret = dependencies.secret();
        const result = await action(request, secret);
        if ("unchanged" in result) return Response.json({ unchangedCommitment: true }, { headers: uncacheable });
        const snapshot = reconcileVerifiedDecisions(result);
        const expiresAt = stateExpiry();
        const state = sealState(snapshot, secret, expiresAt);
        if (state.length > 320_000) throw new AppError("analysis_too_large", 422, "This analysis has too many details. Try a more focused request.");
        return Response.json({
          ...deriveAnalysis(snapshot, state), revisionId: revisionId(snapshot), expiresAt,
          conflictChoices: conflictChoices(snapshot), revisable: revisableDecisions(snapshot),
        }, { headers: uncacheable });
      } catch (error) {
        const failure = error instanceof AppError ? error : new AppError("unexpected", 500, "BriefReady could not finish this analysis. Try again.", true);
        return Response.json({ error: { code: failure.code, message: failure.message, retryable: failure.retryable } },
          { status: failure.status, headers: { ...uncacheable, ...(failure.status === 429 ? { "Retry-After": String(failure.retryAfter ?? 60) } : {}) } });
      }
    };
  }

  return {
    analyse: route(async (request) => {
      const input = validated(projectRequestSchema, await parseBody(request, 80_000), `Enter a project request between 1 and ${MAX_REQUEST.toLocaleString("en")} characters.`);
      const source: Source = { id: "request", kind: "request", text: input.request, questionId: null };
      const provider = dependencies.provider();
      const output = await extractWithRetry(provider, extractionMessages([source]), request.signal, dependencies.timeouts);
      if (!output.isProjectRequest) throw new AppError("not_a_project", 422, "This text does not appear to describe a project. Paste a client request and try again.");
      const snapshot = initialSnapshot(output, source);
      if (!output.decisions.length && !snapshot.requirements.some(({ evidence }) => evidence.length)) {
        throw new AppError("no_decisions", 422, "The request did not provide enough context to identify project decisions. Add more detail.");
      }
      return auditSnapshot({ ...snapshot, projectId: randomUUID() }, provider, request.signal);
    }),
    clarify: route(async (request, secret) => {
      const body = await parseBody(request, maxBytes);
      if (body && typeof body === "object" && "action" in body) {
        const selection = validated(conflictActionSchema, body, "Choose an available source alternative.");
        const prior = openState(selection.state, secret);
        const next = prior.projectId === selection.projectId && revisionId(prior) === selection.revisionId
          ? resolveConflict(prior, selection) : undefined;
        if (!next) throw new AppError("conflict_unavailable", 409, "This choice is unavailable for this revision. Review the current conflict.");
        return auditSnapshot(next, undefined, request.signal, prior);
      }
      const input = validated(clarificationInputSchema, body, `Enter a client answer between 1 and ${MAX_ANSWER.toLocaleString("en")} characters.`);
      const signed = openState(input.state, secret);
      if (input.revisionId && (revisionId(signed) !== input.revisionId || signed.projectId !== input.projectId))
        throw new AppError("question_unavailable", 409, "This answer is for a different project revision. Review the current decision.");
      const prior = reconcileVerifiedDecisions(signed);
      const source: Source = { id: `answer-${prior.clarifications.length + 1}`, kind: "clarification", questionId: input.questionId, text: input.answer };
      if (prior.clarifications.at(-1)?.questionId === input.questionId &&
          prior.clarifications.at(-1)?.text.trim() === input.answer.trim() && input.questionId.startsWith("revision-"))
        return prior;
      const revisionTarget = prior.requirements.find((row) => input.questionId === `revision-${row.id}` &&
        revisableDecisions(prior).includes(row.id));
      const question = revisionTarget ? {
        id: input.questionId, status: "open" as const, text: "What change is the client proposing?",
        requirementId: revisionTarget.id, priority: "high" as const,
      } : deriveAnalysis(prior).questions.find(({ id, status }) => id === input.questionId && status === "open");
      if (!question) throw new AppError("question_unavailable", 409, "This question is no longer open. Choose an unresolved question.");
      const adjudicated = prior.resolutions?.some(({ decisionId, alternatives }) =>
        decisionId === question.requirementId && alternatives.some(({ sourceId }) =>
          prior.clarifications.some((answer) => answer.id === sourceId && answer.questionId === question.id &&
            answer.text.trim() === input.answer.trim())));
      if (revisionTarget && isEquivalentCommitment(revisionTarget, prior.sources, source))
        return { unchanged: true as const };
      if (adjudicated) return prior;
      const lastAnswer = prior.clarifications.at(-1);
      if (lastAnswer?.questionId === question.id && lastAnswer.text.trim() === input.answer.trim()) return prior;
      if (prior.clarifications.length >= MAX_CLARIFICATIONS) throw new AppError("clarification_limit", 422, "This session has reached its clarification limit. Export the brief before starting a new analysis.");
      const targetKey = prior.requirements.find(({ id }) => id === question.requirementId)!.key;
      const messages = extractionMessages([...prior.sources, source], { prior: prior.requirements, targetKey, question: question.text });
      const provider = dependencies.provider();
      const output = await extractWithRetry(provider, messages, request.signal, { ...dependencies.timeouts, operation: "clarify" });
      const baseline = revisionTarget ? { ...prior, requirements: prior.requirements.map((row) =>
        row.id === revisionTarget.id ? { ...row, currentEvidenceCount: row.currentEvidenceCount ?? 1 } : row) } : prior;
      const next = applyClarification(baseline, output.isProjectRequest ? output : { ...output, decisions: [], conflicts: [] }, source, question);
      const outcome = next.clarifications.at(-1)?.outcome;
      if (!output.isProjectRequest && outcome !== "resolved" && outcome !== "conflict") {
        throw new AppError("unrelated_answer", 422, "This answer could not be connected to the project. Check the answer and try again.");
      }
      return auditSnapshot(next, provider, request.signal, prior);
    }),
  };
}
