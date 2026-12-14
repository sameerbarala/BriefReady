import { useMemo, useState } from "react";
import { commitmentEvidence } from "../lib/commitment-evidence";
import { supportedText } from "../lib/analysis";
import { compareSnapshots, type ProjectHistory } from "../lib/history";
import { categoryLabel, type Requirement } from "../lib/models";
import { SectionHead, type ShowEvidence } from "./results";

const filters = ["all", "added", "removed", "modified", "reconciled"] as const;

function Decision({ row, snapshot, onEvidence }: { row?: Requirement; snapshot: ProjectHistory["revisions"][number]["snapshot"]; onEvidence: ShowEvidence }) {
  if (!row) return <span>—</span>;
  const conflict = snapshot.conflicts.find(({ requirementIds }) => requirementIds.includes(row.id));
  const entries = commitmentEvidence(row, snapshot) ?? row.evidence.map((span) => ({ span, role: "" }));
  return <>
    <strong>{conflict?.priorCommitment ? `Active commitment · ${supportedText(conflict.priorCommitment)}` :
      supportedText(row) || row.description}</strong>
    <div>{categoryLabel[row.category]} · {row.status} · {row.intent}</div>
    {row.semanticAudit && <small>Audit · {row.semanticAudit.verdict.replaceAll("_", " ")}</small>}
    {row.evidence.length > 0 && <details><summary>Evidence</summary>
      {entries.map(({ span, role }) => <button className="text-link history-quote" type="button"
        key={`${span.sourceId}-${span.start}`} onClick={() => onEvidence(entries.map((entry) => entry.span), span, role || "Historical evidence")}>
        {role && `${role} · `}“{span.quote}”
      </button>)}
    </details>}
  </>;
}

export function History({ history, onEvidence }: { history: ProjectHistory; onEvidence: ShowEvidence }) {
  const { revisions } = history;
  const [left, setLeft] = useState<string>();
  const [right, setRight] = useState<string>();
  const [filter, setFilter] = useState<typeof filters[number]>("all");
  const earlierVersions = revisions.slice(0, -1);
  const before = earlierVersions.find(({ id }) => id === left) ?? revisions[0];
  const laterVersions = revisions.filter(({ number }) => number > before.number);
  const after = laterVersions.find(({ id }) => id === right) ?? laterVersions.at(-1);
  const changes = after && compareSnapshots(before.snapshot, after.snapshot);
  const timeline = useMemo(() => revisions.map((revision, index) => {
    const previous = revisions[index - 1];
    const { counts } = compareSnapshots(previous?.snapshot, revision.snapshot);
    const answerId = revision.answerId ?? (revision.origin === "Client clarification" &&
      revision.sourceIds.length > (previous?.sourceIds.length ?? 0) ? revision.sourceIds.at(-1) : undefined);
    const answer = history.sources.find(({ id }) => id === answerId);
    return { revision, counts, answer, latest: index === revisions.length - 1 };
  }).reverse(), [history.sources, revisions]);
  return <>
    <SectionHead title="Version history" description="Review read-only snapshots. Your current brief stays active." />
    <ol className="revision-list">
      {timeline.map(({ revision, counts, answer, latest }) => <li key={revision.id}>
          <div className="revision-heading"><strong>Version {revision.number}</strong>
            {latest && <span className="status revision-latest">Latest snapshot</span>}</div>
          <div>{revision.origin} · <time dateTime={revision.created}>{new Date(revision.created).toLocaleString()}</time></div>
          <small>{revision.snapshot.readiness.percentage}% {revision.snapshot.readiness.pendingVerification ? "provisional readiness" : "readiness"} · {counts.added} added · {counts.removed} removed · {counts.modified} modified
            {counts.reconciled ? ` · ${counts.reconciled} reconciled` : ""}</small>
          {revision.snapshot.resolutions?.at(-1) && revision.origin.startsWith("Conflict") &&
            <div>{revision.snapshot.resolutions.at(-1)!.reason} “{revision.snapshot.resolutions.at(-1)!.selected.quote}”</div>}
          {answer && <details><summary>Client answer</summary><blockquote className="revision-answer">{answer.text}</blockquote></details>}
          <details><summary>Generated brief and working checkpoint</summary>
            <pre>{revision.snapshot.brief.markdown}</pre>
            {revision.draft !== null && <><strong>Manual draft</strong><pre>{revision.draft}</pre></>}
            <p>{revision.done.length} completed checklist items at this checkpoint.</p>
          </details>
        </li>)}
    </ol>
    {after && changes ? <>
    <h3 className="subsection-title">Compare snapshots</h3>
    <div className="history-select">
      <label>Earlier version<select value={before.id} onChange={(event) => setLeft(event.target.value)}>
        {earlierVersions.map(({ id, number }) => <option key={id} value={id}>Version {number}</option>)}
      </select></label>
      <label>Comparison version<select value={after.id} onChange={(event) => setRight(event.target.value)}>
        {laterVersions.map(({ id, number }) => <option key={id} value={id}>Version {number}</option>)}
      </select></label>
      <label>Show changes<select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
        {filters.map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
    </div>
    <p className="comparison-readiness">Readiness · {before.snapshot.readiness.percentage}%{before.snapshot.readiness.pendingVerification && " provisional"} → {after.snapshot.readiness.percentage}%{after.snapshot.readiness.pendingVerification && " provisional"}</p>
    <p>{changes.introduced.length} new conflicts · {changes.closed.length} closed conflicts · {changes.resolved.length} newly resolved questions</p>
    {!!changes.activityChanges.length && <ul>{changes.activityChanges.map(({ label, before, after }) =>
      <li key={label}>{label} · {before} → {after}</li>)}</ul>}
    <table className="version-table" role="table">
      <caption>Decision changes from version {before.number} to version {after.number}</caption>
      <thead><tr><th scope="col">Version {before.number}</th><th scope="col">Version {after.number}</th></tr></thead>
      <tbody>{changes.rows.filter(({ kind }) => filter === "all" || filter === kind).map(({ kind, before: oldRow, after: newRow, fields }) =>
        <tr key={`${oldRow?.id}:${newRow?.id}`}><td><span className="mobile-version" aria-hidden="true">Version {before.number}</span><small className={`change-kind change-${kind}`}>{kind}{fields.length ? ` · ${fields.join(", ")}` : ""}</small>
          <Decision row={oldRow} snapshot={before.snapshot} onEvidence={onEvidence} /></td><td><span className="mobile-version" aria-hidden="true">Version {after.number}</span><Decision row={newRow} snapshot={after.snapshot} onEvidence={onEvidence} /></td></tr>)}</tbody>
    </table>
    {!changes.rows.some(({ kind }) => filter === "all" || filter === kind) && <p>No decision changes match this comparison.</p>}
    </> : <section className="potential" aria-labelledby="history-comparison-empty">
      <h3 id="history-comparison-empty">Only one version so far</h3>
      <p>Record a client clarification or resolve a conflict to create a second version and compare changes.</p>
    </section>}
  </>;
}
