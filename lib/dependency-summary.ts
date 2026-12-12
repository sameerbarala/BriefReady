import { activityStatusLabels, type DependencyReport } from "./dependency-graph";

const markdownText = (text: string) => text.replace(/[\t\r\n]+/g, " ").replace(/[\\<>&`*_\[\]]/g, "\\$&");

export function dependencySummary(report: DependencyReport | null): string {
  if (!report?.activities.length) return "";
  const lines = report.activities.map(({ node, status, direct, indirect }) => {
    const blockers = [...direct, ...indirect].map(({ label }) => label).join(", ");
    const after = report.incoming.get(node.id)!.flatMap(({ from }) => {
      const upstream = report.nodes.get(from)!;
      return upstream.type === "activity" ? [upstream.label] : [];
    }).join(", ");
    return `- ${markdownText(`${node.label} · ${activityStatusLabels[status]}${blockers ? ` · Review or resolve: ${blockers}` : ""}${after ? ` · Follows: ${after}` : ""}`)}`;
  });
  return ["", "## Dependency summary", "", "Suggested activities based on known dependencies. Readiness does not track work completion.", "", ...lines, ""].join("\n");
}
