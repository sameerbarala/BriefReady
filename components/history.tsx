import { useState } from "react";
import { commitmentEvidence } from "../lib/commitment-evidence";
import { supportedText } from "../lib/analysis";
import { compareSnapshots, type ProjectHistory } from "../lib/history";
import { categoryLabel, type Evidence, type Requirement } from "../lib/models";
import { SectionHead } from "./results";

const filters = ["all", "added", "removed", "modified", "reconciled"] as const;

function Decision({ row, snapshot, onEvidence }: { row?: Requirement; snapshot: ProjectHistory["revisions"][number]["snapshot"]; onEvidence: (spans: Evidence[], span?: Evidence) => void }) {
  if (!row) return <span>—</span>;
  const conflict = snapshot.conflicts.find(({ requirementIds }) => requirementIds.includes(row.id));
  const entries = commitmentEvidence(row, snapshot) ?? row.evidence.map((span) => ({ span, role: "" }));
  return <>
    <strong>{conflict?.priorCommitment ? `Active commitment · ${supportedText(conflict.priorCommitment)}` :
      supportedText(row) || row.description}</strong>
    <div>{categoryLabel[row.category]} · {row.status} · {row.intent}</div>
    <small>{row.id}{row.semanticAudit && ` · ${row.semanticAudit.verdict.replace("_", " ")}`}</small>
    {row.evidence.length > 0 && <details><summary>Evidence</summary>
      {entries.map(({ span, role }) => <button className="text-link history-quote" type="button"
        key={`${span.sourceId}-${span.start}`} onClick={() => onEvidence(entries.map((entry) => entry.span), span)}>
        {role && `${role} · `}“{span.quote}”
      </button>)}
    </details>}
  </>;
}

export function History({ history, onEvidence }: { history: ProjectHistory; onEvidence: (spans: Evidence[], span?: Evidence) => void }) {
  const { revisions } = history;
  const [left, setLeft] = useState<string>();
  const [right, setRight] = useState<string>();
  const [filter, setFilter] = useState<typeof filters[number]>("all");
  const before = revisions.find(({ id }) => id === left) ?? revisions[0];
  const after = revisions.find(({ id }) => id === right) ?? revisions.at(-1)!;
  const changes = compareSnapshots(before.snapshot, after.snapshot);
  return <>
    <SectionHead title="Version history" description="Review read-only snapshots. Your current brief stays active." />
    <ol className="revision-list">
      {revisions.map((revision, index) => {
        const { counts } = compareSnapshots(revisions[index - 1]?.snapshot, revision.snapshot);
        return <li key={revision.id}>
          <strong>Version {revision.number}{index === revisions.length - 1 ? " · Latest snapshot" : ""}</strong>
          <div>{revision.origin} · <time dateTime={revision.created}>{new Date(revision.created).toLocaleString()}</time></div>
          <small>{revision.snapshot.readiness.percentage}% readiness · {counts.added} added · {counts.removed} removed · {counts.modified} modified
            {counts.reconciled ? ` · ${counts.reconciled} reconciled` : ""}</small>
          {revision.snapshot.resolutions?.at(-1) && revision.origin.startsWith("Conflict") &&
            <div>{revision.snapshot.resolutions.at(-1)!.reason} “{revision.snapshot.resolutions.at(-1)!.selected.quote}”</div>}
          <details><summary>Generated brief and working checkpoint</summary>
            <pre>{revision.snapshot.brief.markdown}</pre>
            {revision.draft !== null && <><strong>Manual draft</strong><pre>{revision.draft}</pre></>}
            <p>{revision.done.length} completed checklist items at this checkpoint.</p>
          </details>
        </li>;
      })}
    </ol>
    {revisions.length === 1 && <p>Resolve a decision or apply a client clarification to compare successive versions.</p>}
    <div className="history-select">
      <label>Earlier version<select value={before.id} onChange={(event) => setLeft(event.target.value)}>
        {revisions.map(({ id, number }) => <option key={id} value={id}>Version {number}</option>)}
      </select></label>
      <label>Comparison version<select value={after.id} onChange={(event) => setRight(event.target.value)}>
        {revisions.map(({ id, number }) => <option key={id} value={id}>Version {number}</option>)}
      </select></label>
      <label>Show changes<select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
        {filters.map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
    </div>
    <p>{changes.introduced.length} new conflicts · {changes.closed.length} closed conflicts · {changes.resolved.length} newly resolved questions</p>
    {!!changes.activityChanges.length && <ul>{changes.activityChanges.map(({ label, before, after }) =>
      <li key={label}>{label} · {before} → {after}</li>)}</ul>}
    <table className="version-table">
      <caption>Decision changes from version {before.number} to version {after.number}</caption>
      <thead><tr><th scope="col">Version {before.number}</th><th scope="col">Version {after.number}</th></tr></thead>
      <tbody>{changes.rows.filter(({ kind }) => filter === "all" || filter === kind).map(({ kind, before: oldRow, after: newRow, fields }) =>
        <tr key={`${oldRow?.id}:${newRow?.id}`}><td><small className="change-kind">{kind}{fields.length ? ` · ${fields.join(", ")}` : ""}</small>
          <Decision row={oldRow} snapshot={before.snapshot} onEvidence={onEvidence} /></td><td><Decision row={newRow} snapshot={after.snapshot} onEvidence={onEvidence} /></td></tr>)}</tbody>
    </table>
    {!changes.rows.some(({ kind }) => filter === "all" || filter === kind) && <p>No decision changes match this comparison.</p>}
  </>;
}
