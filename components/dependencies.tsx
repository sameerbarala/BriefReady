import { useState } from "react";
import { activityStatuses, activityStatusLabels, inspectDependencies, type DependencyEdge, type DependencyNode } from "../lib/dependency-graph";
import type { AnalysisResult, Evidence } from "../lib/models";
import { Quotes, SectionHead } from "./results";

const resolutionLabels = { satisfied: "Verified", unresolved: "Unresolved", review: "Needs evidence review" };

export function Dependencies({ result, onDecision, onQuestion, onEvidence }: {
  result: AnalysisResult;
  onDecision: (id: string) => void;
  onQuestion: (id: string) => void;
  onEvidence: (spans: Evidence[], selected?: Evidence) => void;
}) {
  const [mode, setMode] = useState<"graph" | "list">("graph");
  const [selected, setSelected] = useState("");
  const report = inspectDependencies(result.dependencies ?? (result.dependencies === undefined ? { nodes: [], edges: [] } : null));
  if (!report) return <>
    <SectionHead title="Dependencies" />
    <p role="status" className="empty-line">Dependency data could not be validated. Review the requirements and client questions.</p>
  </>;
  if (!report.activities.length) return <>
    <SectionHead title="Dependencies" />
    <p className="empty-line">BriefReady found too little reviewed scope to establish dependencies for this project.</p>
  </>;

  const { nodes, activities, graph, incoming, impacts, ancestors } = report;
  const node = nodes.get(selected) ?? activities[0].node;
  const activity = activities.find((entry) => entry.node.id === node.id);
  const row = node.type === "decision" ? result.requirements.find(({ id }) => id === node.requirementId) : undefined;
  const questionFor = (requirementId: string) => result.questions.find((q) => q.requirementId === requirementId && q.status === "open");
  const activityStatus = (id: string) => activities.find((entry) => entry.node.id === id)?.status;
  const status = (item: DependencyNode) => item.type === "activity" ? activityStatusLabels[activityStatus(item.id)!] : resolutionLabels[item.resolution];
  const selectNode = (item: DependencyNode) => <button type="button" aria-pressed={node.id === item.id}
    className="filter-button dependency-node" onClick={() => setSelected(item.id)}>{item.label}<small>{status(item)}</small></button>;
  const linkedDecision = (decision: Extract<DependencyNode, { type: "decision" }>) => {
    const question = questionFor(decision.requirementId);
    return <li key={decision.id}>{selectNode(decision)} {question && <button className="text-link" type="button"
      onClick={() => onQuestion(question.id)}>Answer question about {decision.label}</button>}</li>;
  };
  const upstream = incoming.get(node.id)!;
  const downstream = graph.edges.filter(({ from }) => from === node.id);
  const affected = activities.filter(({ node: item }) => item.id !== node.id && ancestors.get(item.id)!.has(node.id));
  const linkList = (edges: DependencyEdge[], end: "from" | "to") => <ul className="dependency-links">{edges.map((edge) =>
    <li key={edge[end]}>{selectNode(nodes.get(edge[end])!)} <span>{edge.origin === "inferred" ? "Inferred" : "Explicit"} · {edge.reason}</span></li>)}</ul>;
  const questionImpacts = impacts.flatMap((impact) => {
    const decision = nodes.get(impact.id);
    const question = decision?.type === "decision" ? questionFor(decision.requirementId) : undefined;
    return question && decision ? [{ impact, question, decision }] : [];
  });

  return <>
    <SectionHead title="Dependencies" description="Suggested activities and their known prerequisites. Planning readiness is separate from work completion." />
    <dl className="dependency-counts">
      <div><dt>Total activities</dt><dd>{activities.length}</dd></div>
      {activityStatuses.map((value) => <div key={value}><dt>{activityStatusLabels[value]}</dt><dd>{activities.filter(({ status }) => status === value).length}</dd></div>)}
    </dl>
    {!!report.cycleMembers.length && <p role="status" className="empty-line">A cycle prevents sequencing for some activities. Select a conflicted activity to inspect it.</p>}
    <div className="brief-mode" role="group" aria-label="Dependency view">
      <button className="filter-button" type="button" aria-pressed={mode === "graph"} onClick={() => setMode("graph")}>Graph</button>
      <button className="filter-button" type="button" aria-pressed={mode === "list"} onClick={() => setMode("list")}>List</button>
    </div>
    {mode === "graph" ? <div className="dependency-neighborhood" aria-label="Dependency graph">
      <label htmlFor="dependency-node-picker">Jump to a node</label>
      <select id="dependency-node-picker" value={node.id} onChange={(event) => setSelected(event.target.value)}>
        {graph.nodes.map((item) => <option key={item.id} value={item.id}>{item.label} · {status(item)}</option>)}
      </select>
      <div className="dependency-columns">
        <section aria-label="Prerequisite nodes"><h3>Prerequisites</h3>{upstream.map(({ from }) =>
          <div className="dependency-branch" key={from}>{selectNode(nodes.get(from)!)}<span aria-hidden="true">→</span></div>)}
          {!upstream.length && <p>None identified</p>}
        </section>
        <section aria-label="Selected node"><h3>Selected node</h3>{selectNode(node)}</section>
        <section aria-label="Dependent nodes"><h3>Dependents</h3>{downstream.map(({ to }) =>
          <div className="dependency-branch" key={to}><span aria-hidden="true">→</span>{selectNode(nodes.get(to)!)}</div>)}
          {!downstream.length && <p>None identified</p>}
        </section>
      </div>
    </div> : <ul className="dependency-links" aria-label="Activities">
      {activities.map(({ node: item, direct, indirect }) => <li key={item.id}>{selectNode(item)}
        {!!(direct.length + indirect.length) && <span>{direct.length} direct · {indirect.length} indirect</span>}</li>)}
    </ul>}
    <section className="dependency-detail" aria-label="Selected node details">
      <h3>{node.label}</h3>
      <p>{status(node)}{node.type === "activity" ? ` · ${node.purpose}` : " · Reviewed requirement"}</p>
      {row && <>
        <p>{row.scopeQualifier === "conditional" ? "Conditional requirement · " : ""}{row.semanticAudit?.explanation ?? "No semantic audit verdict is available."}</p>
        <button className="text-link" type="button" onClick={() => onDecision(row.id)}>Open related requirement and audit verdict</button>
        {questionFor(row.id) && <button className="text-link" type="button" onClick={() => onQuestion(questionFor(row.id)!.id)}>Open related client question</button>}
        <Quotes spans={row.evidence} onEvidence={onEvidence} />
      </>}
      {!!activity?.cycleDependencies.length && <p>Cycle members affecting this activity · {activity.cycleDependencies.map((id) => nodes.get(id)!.label).join(", ")}</p>}
      {!!activity?.direct.length && <><h4>Direct blockers</h4><ul className="dependency-links">{activity.direct.map(linkedDecision)}</ul></>}
      {!!activity?.indirect.length && <><h4>Indirect blockers</h4><ul className="dependency-links">{activity.indirect.map(linkedDecision)}</ul></>}
      {!!upstream.length && <><h4>Prerequisites and reasons</h4>{linkList(upstream, "from")}</>}
      {!!downstream.length && <><h4>Direct dependents and reasons</h4>{linkList(downstream, "to")}</>}
      {!!affected.length && <><h4>Downstream activities ({affected.length})</h4><ul className="dependency-links">{affected.map(({ node: item }) =>
        <li key={item.id}>{selectNode(item)}</li>)}</ul></>}
    </section>
    <section className="dependency-detail" aria-label="Highest-impact unresolved decisions">
      <h3>Highest-impact unresolved decisions</h3>
      {questionImpacts.length ? <ol className="dependency-links">{questionImpacts.map(({ impact, question, decision }) =>
        <li key={impact.id}><button type="button" className="text-link" onClick={() => onQuestion(question.id)}>{question.text}</button>
          <span>{impact.total} affected · {impact.direct} direct · {impact.indirect} indirect</span>
          {selectNode(decision)}
          <span>{graph.edges.find(({ from }) => from === impact.id)?.reason}</span></li>)}</ol> :
        <p>{impacts.length ? "Review the flagged prerequisites for evidence or unresolved scope." : "All linked decision prerequisites are resolved."}</p>}
    </section>
  </>;
}
