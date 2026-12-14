import { ArrowRight } from "lucide-react";
import { inspectDependencies } from "../lib/dependency-graph";
import type { AnalysisResult } from "../lib/models";
import { Readiness, SectionHead } from "./results";

type OverviewView = "requirements" | "questions" | "risks" | "checklist" | "dependencies" | "conflicts" | "history" | "brief";

export function Overview({ result, completed, version, onNavigate }: {
  result: AnalysisResult;
  completed: number;
  version: number;
  onNavigate: (view: OverviewView) => void;
}) {
  const open = result.questions.filter(({ status }) => status === "open").length;
  const conflicts = result.conflicts.length;
  const verifying = result.questions.some(({ status }) => status === "verification_pending");
  const report = inspectDependencies(result.dependencies);
  const ready = report?.activities.filter(({ status }) => status === "ready").length;
  const blocked = report?.activities.filter(({ status }) => status === "blocked").length;
  const next = conflicts ? { view: "conflicts", label: "Review unresolved conflicts" } as const
    : open ? { view: "questions", label: "Review open client questions" } as const
      : verifying ? { view: "questions", label: "Review answers awaiting verification" } as const
        : { view: "brief", label: "Review the project brief" } as const;
  const metrics = [
    { label: "Open client questions", value: open, view: "questions" },
    { label: "Unresolved conflicts", value: conflicts, view: "conflicts" },
    { label: "Ready / blocked activities", value: report ? `${ready} / ${blocked}` : "—", view: "dependencies" },
    { label: "Deliverables completed", value: `${completed} / ${result.deliverables.length}`, view: "checklist" },
    { label: "Current brief version", value: version, view: "history" },
  ] as const;
  const highPriority = result.questions.filter(({ status, priority }) => status === "open" && priority === "high").slice(0, 3);

  return <>
    <SectionHead title="Workspace overview" description={result.summary || undefined} />
    <Readiness result={result} />
    <div className="overview-metrics">{metrics.map(({ label, value, view }) =>
      <button key={label} className="overview-metric" type="button" onClick={() => onNavigate(view)}>
        <span>{label}</span><strong>{value}</strong><ArrowRight size={16} aria-hidden="true" />
      </button>)}</div>
    <p className="metric-note">Project readiness measures requirement clarity. Activities are ready when their prerequisites are defined. Deliverables progress reflects your checklist.</p>
    <section className="overview-next" aria-labelledby="overview-next-title">
      <h3 id="overview-next-title">Next steps</h3>
      <button className="button button-primary button-small" type="button" onClick={() => onNavigate(next.view)}>
        {next.label}<ArrowRight size={15} aria-hidden="true" />
      </button>
      {highPriority.length > 0 && <><h4>High-priority questions</h4><ul>
        {highPriority.map(({ id, text }) => <li key={id}>{text}</li>)}
      </ul></>}
    </section>
  </>;
}
