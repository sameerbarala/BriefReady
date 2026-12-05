import { analysisSchema, type AnalysisResult } from "./models";

export async function submitAnalysis(
  endpoint: "analyse" | "clarify", body: object, signal: AbortSignal,
): Promise<AnalysisResult> {
  const response = await fetch(`/api/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message ?? "The service could not complete this request. Try again.");
  const result = analysisSchema.safeParse(data);
  if (!result.success) throw new Error("The workspace received an incomplete result. Try again.");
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
