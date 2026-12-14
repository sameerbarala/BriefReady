import { retryAfterSeconds } from "./retry-after";
import { analysisSchema, type AnalysisResult } from "./models";

export class AnalysisRequestError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

export function formatCooldown(seconds: number) {
  return [Math.floor(seconds / 3600) && `${Math.floor(seconds / 3600)}h`,
    Math.floor(seconds / 60) % 60 && `${Math.floor(seconds / 60) % 60}m`,
    seconds % 60 && `${seconds % 60}s`].filter(Boolean).join(" ") || "0s";
}

export async function submitAnalysis(
  endpoint: "analyse" | "clarify", body: object, signal: AbortSignal, onCooldown?: (seconds: number) => void, onFallback?: () => void,
): Promise<AnalysisResult | { unchangedCommitment: true }> {
  const response = await fetch(`/api/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json",
      ...(endpoint === "analyse" && { "X-BriefReady-Attempt": crypto.randomUUID() }) },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(55_000)]),
  });
  signal.throwIfAborted();
  const base = response.headers.get("x-briefready-base-revision");
  if (base !== null && (!("revisionId" in body) || body.revisionId !== base)) {
    throw new AnalysisRequestError("A response for an older project revision was ignored. Your current work is still open.", true);
  }
  if (response.headers.get("x-briefready-fallback") === "groq") onFallback?.();
  const retryAfter = retryAfterSeconds(response.headers.get("retry-after"));
  if (retryAfter !== undefined) onCooldown?.(retryAfter);
  const data = await response.json().catch(() => null);
  signal.throwIfAborted();
  if (!response.ok) {
    const message = typeof data?.error?.message === "string" ? data.error.message : undefined;
    const fallback = response.status === 429
      ? "Too many requests in a short period. Wait a moment before retrying."
      : "The service could not complete this request. Try again.";
    throw new AnalysisRequestError(message || fallback, data?.error?.retryable ?? (response.status === 429 || response.status >= 500));
  }
  if (endpoint === "clarify" && data?.unchangedCommitment === true) return { unchangedCommitment: true };
  const result = analysisSchema.safeParse(data);
  if (!result.success) throw new Error("The workspace received an incomplete result. Try again.");
  const { dependencies, requirements } = result.data;
  if (dependencies) {
    const ids = new Set(requirements.map(({ id }) => id));
    if (dependencies.nodes.some((node) => node.type === "decision" && !ids.has(node.requirementId))) {
      return { ...result.data, dependencies: null };
    }
  }
  return result.data;
}

export function downloadBrief(markdown: string) {
  const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "briefready-project-brief.md";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
