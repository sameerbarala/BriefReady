import { useMemo, useState } from "react";
import { ArrowRight, MessageSquareText } from "lucide-react";
import { activityStatuses, activityStatusLabels, inspectDependencies, type ActivityStatus, type DependencyEdge, type DependencyNode } from "../lib/dependency-graph";
import type { AnalysisResult } from "../lib/models";
import { Quotes, SectionHead, type ShowEvidence } from "./results";

const resolutionLabels = { satisfied: "Verified", unresolved: "Unresolved", review: "Needs evidence review" };
const statusHelp: Record<ActivityStatus, string> = {
  ready: "Known decisions are settled. Earlier work may still need to finish.",
  blocked: "At least one decision needs a client answer or a conflict resolution.",
  review: "Check the evidence for at least one decision before planning this work.",
  conflict: "Some activities wait on each other in a loop. Review their order before starting.",
};

function nextStepsTo(target: string, incoming: ReadonlyMap<string, DependencyEdge[]>) {
  const next = new Map([[target, ""]]);
  const queue = [target];
  for (const id of queue) {
    for (const { from } of incoming.get(id) ?? []) {
      if (next.has(from)) continue;
      next.set(from, id);
      queue.push(from);
    }
  }
  return next;
}

export function Dependencies({ result, onDecision, onQuestion, onEvidence }: {
  result: AnalysisResult;
  onDecision: (id: string) => void;
  onQuestion: (id: string) => void;
  onEvidence: ShowEvidence;
}) {
  const [mode, setMode] = useState<"graph" | "list">("graph");
  const [selected, setSelected] = useState("");
  const report = useMemo(() => inspectDependencies(
    result.dependencies ?? (result.dependencies === undefined ? { nodes: [], edges: [] } : null),
  ), [result.dependencies]);
  if (!report) return <>
    <SectionHead title="Dependencies" />
    <p role="status" className="empty-line">Dependency data could not be validated. Review the requirements and client questions.</p>
  </>;
  if (!report.activities.length) return <>
    <SectionHead title="Dependencies" />
    <p className="empty-line">BriefReady found too little reviewed scope to establish dependencies for this project.</p>
  </>;

  const { nodes, activities, graph, incoming, impacts, ancestors } = report;
  const node = nodes.get(selected) ?? activities.find(({ status }) => status === "blocked")?.node ?? activities[0].node;
  const activityById = new Map(activities.map((entry) => [entry.node.id, entry]));
  const activity = activityById.get(node.id);
  const row = node.type === "decision" ? result.requirements.find(({ id }) => id === node.requirementId) : undefined;
  const questionFor = (requirementId: string) => result.questions.find((q) => q.requirementId === requirementId && q.status === "open");
  const selectedQuestion = row && questionFor(row.id);
  const statusKey = (item: DependencyNode) => item.type === "activity" ? activityById.get(item.id)!.status : item.resolution;
  const statusLabel = (item: DependencyNode) => item.type === "activity" ? activityStatusLabels[activityById.get(item.id)!.status] : resolutionLabels[item.resolution];
  const selectNode = (item: DependencyNode) => <button type="button" aria-pressed={node.id === item.id}
    className={`filter-button dependency-node node-${item.type}`} onClick={() => setSelected(item.id)}>
    <strong>{item.label}</strong><span className="dependency-status" data-status={statusKey(item)}>{statusLabel(item)}</span>
  </button>;
  const upstream = incoming.get(node.id)!;
  const downstream = graph.edges.filter(({ from }) => from === node.id);
  const affected = activities.filter(({ node: item }) => item.id !== node.id && ancestors.get(item.id)!.has(node.id));
  const next = activity?.indirect.length ? nextStepsTo(node.id, incoming) : null;
  const pathFrom = (id: string) => {
    const path: string[] = [];
    for (let step = id; step; step = next?.get(step) ?? "") path.push(step);
    return path;
  };

  const linkedDecision = (decision: Extract<DependencyNode, { type: "decision" }>, indirect = false) => {
    const question = questionFor(decision.requirementId);
    return <li className="dependency-blocker" key={decision.id}>
      {selectNode(decision)}
      {indirect && <p className="dependency-path">
        {pathFrom(decision.id).map((id, index) => <span key={id}>
          {index > 0 && <><span aria-hidden="true">→ </span><span className="sr-only"> before </span></>}{nodes.get(id)!.label}
        </span>)}
      </p>}
      {question && <button className="text-link" type="button" onClick={() => onQuestion(question.id)}>Answer question about {decision.label}</button>}
    </li>;
  };
  const linkList = (edges: DependencyEdge[], end: "from" | "to") => <ul className="dependency-links">{edges.map((edge) =>
    <li key={edge[end]}>{selectNode(nodes.get(edge[end])!)} <span>{edge.origin === "inferred" ? "Inferred" : "Explicit"} · {edge.reason}</span></li>)}</ul>;
  const questionImpacts = impacts.flatMap((impact) => {
    const decision = nodes.get(impact.id);
    const question = decision?.type === "decision" ? questionFor(decision.requirementId) : undefined;
    return question ? [{ impact, question }] : [];
  });
  const impactCards = questionImpacts.map(({ impact, question }) => <li key={impact.id}>
    <div><strong>{question.text}</strong><p>{impact.total} {impact.total === 1 ? "activity depends" : "activities depend"} on this answer</p></div>
    <button type="button" className="button button-outline" aria-label={`Answer: ${question.text}`}
      onClick={() => onQuestion(question.id)}><MessageSquareText size={15} aria-hidden="true" /> Answer</button>
  </li>);

  return <>
    <SectionHead title="Dependencies" description="See what you can plan now, what is holding up work, and which client answers to get first." />
    <dl className="dependency-counts">
      {activityStatuses.filter((value) => value !== "conflict" || activities.some(({ status }) => status === value))
        .map((value) => <div key={value}>
          <dt><span className="dependency-status" data-status={value}>{activityStatusLabels[value]}</span></dt>
          <dd><strong>{activities.filter(({ status }) => status === value).length}</strong><span>{statusHelp[value]}</span></dd>
        </div>)}
    </dl>
    {questionImpacts.length > 0 && <section className="dependency-priorities" aria-labelledby="dependency-priorities-title">
      <h3 id="dependency-priorities-title">Start with these client questions</h3>
      <p>These open questions are ordered by how much work depends on the answer.</p>
      <ul>{impactCards.slice(0, 3)}</ul>
      {impactCards.length > 3 && <details><summary>Show {impactCards.length - 3} more questions</summary><ul>{impactCards.slice(3)}</ul></details>}
    </section>}
    {!!report.cycleMembers.length && <p role="status" className="empty-line">Some activities cannot be ordered because their dependencies form a loop. Select an activity marked Dependency conflict to see what is involved.</p>}
    <div className="dependency-view-head">
      <h3>Explore the work</h3>
      <div className="brief-mode" role="group" aria-label="Dependency view">
        <button className="filter-button" type="button" aria-pressed={mode === "graph"} onClick={() => setMode("graph")}>Graph</button>
        <button className="filter-button" type="button" aria-pressed={mode === "list"} onClick={() => setMode("list")}>List</button>
      </div>
    </div>
    {mode === "graph" ? <div className="dependency-neighborhood" aria-label="Dependency graph">
      <div className="graph-legend">
        <span className="legend-decision">Client decision</span><span className="legend-activity">Suggested activity</span>
        <span>Arrows point from what comes first to what depends on it.</span>
      </div>
      <label htmlFor="dependency-node-picker">Jump to a node</label>
      <select id="dependency-node-picker" value={node.id} onChange={(event) => setSelected(event.target.value)}>
        {(["activity", "decision"] as const).map((type) => <optgroup key={type} label={type === "activity" ? "Suggested activities" : "Client decisions"}>
          {graph.nodes.filter((item) => item.type === type).map((item) =>
            <option key={item.id} value={item.id}>{item.label} · {statusLabel(item)}</option>)}
        </optgroup>)}
      </select>
      <div className="dependency-columns">
        <section aria-label="Prerequisite nodes"><h4>What comes first</h4>{upstream.map(({ from }) =>
          <div className="dependency-branch branch-before" key={from}>{selectNode(nodes.get(from)!)}<ArrowRight size={16} aria-hidden="true" /></div>)}
          {!upstream.length && <p>No earlier step identified.</p>}
        </section>
        <section aria-label="Selected node"><h4>You’re viewing</h4>{selectNode(node)}</section>
        <section aria-label="Dependent nodes"><h4>What depends on this</h4>{downstream.map(({ to }) =>
          <div className="dependency-branch branch-after" key={to}><ArrowRight size={16} aria-hidden="true" />{selectNode(nodes.get(to)!)}</div>)}
          {!downstream.length && <p>No next step identified.</p>}
        </section>
      </div>
    </div> : <ul className="dependency-links dependency-activity-list" aria-label="Activities">
      {activities.map(({ node: item, direct, indirect }) => <li key={item.id}>{selectNode(item)}
        {!!(direct.length + indirect.length) && <span>Waiting for {[...direct, ...indirect].map(({ label }) => label).join(", ")}</span>}</li>)}
    </ul>}
    <section className="dependency-detail" aria-label="Selected node details">
      <div className="dependency-detail-title"><h3>{node.label}</h3>
        <span className="dependency-status" data-status={statusKey(node)}>{statusLabel(node)}</span></div>
      {activity && <><p>{activity.node.purpose}</p><p className="dependency-explanation">{statusHelp[activity.status]}</p></>}
      {row && <>
        <p>{row.scopeQualifier === "conditional" ? "Conditional requirement · " : ""}{row.semanticAudit?.explanation ?? "No semantic audit verdict is available."}</p>
        <div className="inline-actions">
          <button className="text-link" type="button" onClick={() => onDecision(row.id)}>Open related requirement and audit verdict</button>
          {selectedQuestion && <button className="text-link" type="button" onClick={() => onQuestion(selectedQuestion.id)}>Open related client question</button>}
        </div>
        <Quotes spans={row.evidence} onEvidence={(spans, span, role) => onEvidence(spans, span, role, row.id)} />
      </>}
      {!!activity?.cycleDependencies.length && <p>Steps in the loop · {activity.cycleDependencies.map((id) => nodes.get(id)!.label).join(", ")}</p>}
      {!!activity?.direct.length && <><h4>Direct blockers</h4><p>Decisions this activity needs directly.</p>
        <ul className="dependency-links">{activity.direct.map((item) => linkedDecision(item))}</ul></>}
      {!!activity?.indirect.length && <><h4>Indirect blockers</h4><p>Decisions that hold up an earlier step. Follow the arrows to see how the delay reaches this activity.</p>
        <ul className="dependency-links">{activity.indirect.map((item) => linkedDecision(item, true))}</ul></>}
      {!!upstream.length && <><h4>Why earlier steps matter</h4>{linkList(upstream, "from")}</>}
      {!!downstream.length && <><h4>Work immediately after this step</h4>{linkList(downstream, "to")}</>}
      {!!affected.length && <details><summary>All affected activities ({affected.length})</summary><ul className="dependency-links">{affected.map(({ node: item }) =>
        <li key={item.id}>{selectNode(item)}</li>)}</ul></details>}
    </section>
  </>;
}
