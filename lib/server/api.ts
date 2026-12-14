import { clarificationContext, constrainClarificationPatch, localPlanningPatch } from "../clarification-scope";
import { isEquivalentCommitment } from "../commitments";
import { clarificationFollowUp, contextualClarification, recordEquivalentAnswer } from "../contextual-answer";
import { exactSpan } from "../coverage";
import { approvedPermission, shortPermissionChoice } from "../permission-coverage";
import { normalise } from "../decisions";
import { createHash, randomUUID } from "node:crypto";
import { conflictChoices, explicitCommitmentSelection, resolveConflict, revisableDecisions } from "../conflict-resolution";
import { reconcileVerifiedDecisions } from "../reconciliation";
import { z } from "zod";
import { applyClarification, applyPermissionCorrection, deriveAnalysis, initialSnapshot, type AnalysisSnapshot } from "../analysis";
import {
  awaitingSourceVerification, clarificationInputSchema, conflictActionSchema, MAX_ANSWER, MAX_CLARIFICATIONS, MAX_REQUEST, projectRequestSchema, verificationActionSchema, verificationPending, type Source,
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
  provider: (correlationId: string, onFallback: () => void) => ModelProvider;
  secret: () => string;
  guard: (request: Request) => void;
  timeouts?: { firstTimeout: number; retryTimeout: number };
}

const live: Dependencies = { provider: (id, onFallback) => configuredProvider(process.env, fetch, id, onFallback), secret: stateSigningSecret, guard };

function errorResponse(error: unknown, fallbackAttempted = false) {
  const failure = error instanceof AppError ? error : new AppError("unexpected", 500, "BriefReady could not finish this analysis. Try again.", true);
  return Response.json({ error: { code: failure.code, message: failure.message, retryable: failure.retryable } }, {
    status: failure.status,
    headers: { ...uncacheable, ...(fallbackAttempted && { "X-BriefReady-Fallback": "groq" }), ...(failure.retryAfter !== undefined && { "Retry-After": String(failure.retryAfter) }) },
  });
}

export function createApi(dependencies: Dependencies = live) {
  function route(cap: number, analysis: boolean, action: (body: unknown, signal: AbortSignal, secret: string, correlationId: string,
    onCooldown: (seconds: number) => void, onFallback: () => void) => Promise<AnalysisSnapshot | { unchanged: true }>) {
    const inFlight = new Map<string, Promise<Response>>();
    async function respond(body: unknown, signal: AbortSignal) {
      let fallbackAttempted = false;
      try {
        const secret = dependencies.secret();
        let auditCooldown: number | undefined;
        const result = await action(body, signal, secret, randomUUID(),
          (seconds) => { auditCooldown = seconds; }, () => { fallbackAttempted = true; });
        const headers = new Headers(uncacheable);
        if (!analysis && body && typeof body === "object" && "revisionId" in body && typeof body.revisionId === "string") {
          headers.set("X-BriefReady-Base-Revision", body.revisionId);
        }
        if (auditCooldown !== undefined) headers.set("Retry-After", String(auditCooldown));
        if (fallbackAttempted) headers.set("X-BriefReady-Fallback", "groq");
        if ("unchanged" in result) return Response.json({ unchangedCommitment: true }, { headers });
        const snapshot = reconcileVerifiedDecisions(result);
        const expiresAt = stateExpiry();
        const state = sealState(snapshot, secret, expiresAt);
        if (state.length > 320_000) throw new AppError("analysis_too_large", 422, "This analysis has too many details. Try a more focused request.");
        return Response.json({
          ...deriveAnalysis(snapshot, state), revisionId: revisionId(snapshot), expiresAt,
          conflictChoices: conflictChoices(snapshot), revisable: revisableDecisions(snapshot),
        }, { headers });
      } catch (error) {
        return errorResponse(error, fallbackAttempted);
      }
    }
    return async (request: Request) => {
      try {
        dependencies.guard(request);
        // Only exact submissions share work, and only while that operation is active.
        const body = await parseBody(request, cap);
        const attempt = request.headers.get("x-briefready-attempt");
        if (analysis && !z.uuid().safeParse(attempt).success) return respond(body, request.signal);
        const id = createHash("sha256").update(JSON.stringify([analysis ? attempt : null, body])).digest("hex");
        const existing = inFlight.get(id);
        if (existing) return (await existing).clone();
        const processing = respond(body, request.signal);
        inFlight.set(id, processing);
        try {
          return (await processing).clone();
        } finally {
          inFlight.delete(id);
        }
      } catch (error) {
        return errorResponse(error);
      }
    };
  }

  return {
    analyse: route(80_000, true, async (body, signal, _secret, correlationId, onCooldown, onFallback) => {
      const input = validated(projectRequestSchema, body, `Enter a project request between 1 and ${MAX_REQUEST.toLocaleString("en")} characters.`);
      const source: Source = { id: "request", kind: "request", text: input.request, questionId: null };
      const provider = dependencies.provider(correlationId, onFallback);
      const output = await extractWithRetry(provider, extractionMessages([source]), signal, dependencies.timeouts);
      if (!output.isProjectRequest) throw new AppError("not_a_project", 422, "This text does not appear to describe a project. Paste a client request and try again.");
      const snapshot = initialSnapshot(output, source);
      if (!output.decisions.length && !snapshot.requirements.some(({ evidence }) => evidence.length)) {
        throw new AppError("no_decisions", 422, "The request did not provide enough context to identify project decisions. Add more detail.");
      }
      return auditSnapshot({ ...snapshot, projectId: randomUUID() }, provider, signal, undefined, onCooldown);
    }),
    clarify: route(maxBytes, false, async (body, signal, secret, correlationId, onCooldown, onFallback) => {
      if (body && typeof body === "object" && "action" in body && body.action === "verify") {
        const input = validated(verificationActionSchema, body, "Choose a request or recorded answer awaiting verification.");
        const prior = openState(input.state, secret);
        const pending = prior.projectId === input.projectId && revisionId(prior) === input.revisionId &&
          (input.answerId === "request"
            ? prior.requirements.some((row) => awaitingSourceVerification(row, "request"))
            : deriveAnalysis(prior).clarifications.some(({ id, outcome }) => id === input.answerId && outcome === "pending_verification"));
        if (!pending) throw new AppError("verification_unavailable", 409, "This source is no longer awaiting verification.");
        return auditSnapshot(prior, dependencies.provider(correlationId, onFallback), signal, prior, onCooldown, input.answerId);
      }
      if (body && typeof body === "object" && "action" in body) {
        const selection = validated(conflictActionSchema, body, "Choose an available source alternative.");
        const prior = openState(selection.state, secret);
        const next = prior.projectId === selection.projectId && revisionId(prior) === selection.revisionId
          ? resolveConflict(prior, selection) : undefined;
        if (!next) throw new AppError("conflict_unavailable", 409, "This choice is unavailable for this revision. Review the current conflict.");
        return auditSnapshot(next, undefined, signal, prior);
      }
      const input = validated(clarificationInputSchema, body, `Enter a client answer between 1 and ${MAX_ANSWER.toLocaleString("en")} characters.`);
      const signed = openState(input.state, secret);
      if (input.revisionId && (revisionId(signed) !== input.revisionId || signed.projectId !== input.projectId))
        throw new AppError("question_unavailable", 409, "This answer is for a different project revision. Review the current decision.");
      const prior = reconcileVerifiedDecisions(signed);
      const revisionTarget = prior.requirements.find((row) => input.questionId === `revision-${row.id}` &&
        revisableDecisions(prior).includes(row.id));
      const recordedQuestion = prior.resolved.find(({ id, requirementId }) => revisionTarget
        ? requirementId === revisionTarget.id : id === input.questionId);
      const currentQuestion = deriveAnalysis(prior).questions.find(({ id, status }) => id === input.questionId && status === "open");
      const contextualConflict = recordedQuestion && prior.conflicts.some(({ id, requirementIds }) =>
        id.startsWith("conflict-contextual-") && requirementIds.includes(recordedQuestion.requirementId));
      const question = (contextualConflict || revisionTarget?.contextual ? recordedQuestion : undefined) ?? (revisionTarget ? {
        id: input.questionId, status: "open" as const, text: "What change is the client proposing?",
        requirementId: revisionTarget.id, priority: "high" as const,
      } : currentQuestion ?? recordedQuestion);
      const lastAnswer = prior.clarifications.findLast(({ questionId }) => questionId === (question?.id ?? input.questionId));
      if (lastAnswer?.text.trim() === input.answer.trim()) return prior;
      if (!question) throw new AppError("question_unavailable", 409, "This question is no longer open. Choose an unresolved question.");
      const source: Source = { id: `answer-${prior.clarifications.length + 1}`, kind: "clarification", questionId: question.id, text: input.answer };
      const target = prior.requirements.find(({ id }) => id === question.requirementId);
      if (!target || verificationPending(target))
        throw new AppError("question_unavailable", 409, "Retry verification of the recorded evidence before sending another answer.");
      const adjudicated = prior.resolutions?.some(({ decisionId, alternatives }) =>
        decisionId === question.requirementId && alternatives.some(({ sourceId }) =>
          prior.clarifications.some((answer) => answer.id === sourceId && answer.questionId === question.id &&
            answer.text.trim() === input.answer.trim())));
      if (revisionTarget && isEquivalentCommitment(revisionTarget, prior.sources, source)) {
        const recorded = recordedQuestion && prior.clarifications.findLast(({ questionId, id }) => questionId === recordedQuestion.id &&
          revisionTarget.evidence.slice(0, revisionTarget.currentEvidenceCount ?? revisionTarget.evidence.length).some(({ sourceId }) => sourceId === id));
        const text = source.text.trim();
        const span = exactSpan(source, text, source.text.indexOf(text));
        if (input.revisionId && target.semanticAudit?.verdict === "supported" && recordedQuestion && recorded && span && recorded.text.trim() !== text &&
            prior.clarifications.length < MAX_CLARIFICATIONS) {
          return recordEquivalentAnswer(prior, { ...source, questionId: recordedQuestion.id }, recordedQuestion, target, span);
        }
        return { unchanged: true as const };
      }
      if (adjudicated) return prior;
      if (prior.clarifications.length >= MAX_CLARIFICATIONS) throw new AppError("clarification_limit", 422, "This session has reached its clarification limit. Export the brief before starting a new analysis.");
      if (!revisionTarget && !currentQuestion && !target.contextual) {
        const text = source.text.trim();
        const span = exactSpan(source, text, source.text.indexOf(text));
        const permission = span && approvedPermission(target) && shortPermissionChoice(span, target.evidence, question.text);
        if (input.revisionId && span && target.status === "confirmed" && target.semanticAudit?.verdict === "supported" &&
            (isEquivalentCommitment(target, prior.sources, source) ||
            permission && normalise(permission.description) === normalise(target.description)))
          return recordEquivalentAnswer(prior, source, question, target, span);
        throw new AppError("question_unavailable", 409, "This question is no longer open. Choose an unresolved question.");
      }
      const permission = applyPermissionCorrection(prior, source, question);
      if (permission) return permission;
      const selection = explicitCommitmentSelection(prior, target, source, question);
      if (selection) return auditSnapshot(selection, undefined, signal, prior);
      const contextual = (!revisionTarget || target.contextual) && contextualClarification(prior, source, question, target);
      if (contextual) return contextual.needsAudit
        ? auditSnapshot(contextual.state, dependencies.provider(correlationId, onFallback), signal, prior, onCooldown, source.id)
        : contextual.state;
      if (contextualConflict) throw new AppError("conflict_unavailable", 409, "Choose an existing alternative using ‘Use’ followed by its wording.");
      const provider = dependencies.provider(correlationId, onFallback);
      let output = localPlanningPatch(target, source);
      if (!output) {
        const messages = extractionMessages([...prior.sources, source], {
          prior: clarificationContext(prior.requirements, target, source.text), targetKey: target.key, question: question.text,
        });
        const extracted = await extractWithRetry(provider, messages, signal, { ...dependencies.timeouts, operation: "clarify" });
        output = constrainClarificationPatch(extracted, target, source);
        const interpreted = revisionTarget ? undefined : contextualClarification(prior, source, question, target, output);
        if (interpreted?.needsAudit) return auditSnapshot(interpreted.state, provider, signal, prior, onCooldown, source.id);
      }
      const baseline = revisionTarget ? { ...prior, requirements: prior.requirements.map((row) =>
        row.id === revisionTarget.id ? { ...row, currentEvidenceCount: row.currentEvidenceCount ?? 1 } : row) } : prior;
      const next = applyClarification(baseline, output.isProjectRequest ? output : { ...output, decisions: [], conflicts: [] }, source, question);
      const answer = next.clarifications.at(-1);
      const outcome = answer?.outcome;
      if (!output.isProjectRequest && outcome !== "resolved" && outcome !== "conflict") {
        throw new AppError("unrelated_answer", 422, "This answer could not be connected to the project. Check the answer and try again.");
      }
      if (answer?.outcome === "open") answer.followUp = clarificationFollowUp(question, target);
      return auditSnapshot(next, provider, signal, prior, onCooldown);
    }),
  };
}
