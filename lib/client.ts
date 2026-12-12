import { analysisSchema, type AnalysisResult } from "./models";

export async function submitAnalysis(
  endpoint: "analyse" | "clarify", body: object, signal: AbortSignal,
): Promise<AnalysisResult | { unchangedCommitment: true }> {
  const response = await fetch(`/api/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(55_000)]),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data?.error?.message === "string" ? data.error.message : undefined;
    const fallback = response.status === 429
      ? "Too many requests in a short period. Wait one minute before retrying."
      : "The service could not complete this request. Try again.";
    throw new Error(message || fallback);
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
