import { useState } from "react";
import { commitmentEvidence, distinctExplanations, sameSpan } from "../lib/commitment-evidence";
import { inspectDependencies } from "../lib/dependency-graph";
import type { AnalysisResult, Evidence } from "../lib/models";
import { SectionHead } from "./results";

export type Choice = NonNullable<AnalysisResult["conflictChoices"]>[number];

export function Conflicts({ result, busy, onChoose, onEvidence, onAnswer }: {
  result: AnalysisResult; busy: boolean; onChoose: (choice: Choice) => void;
  onEvidence: (spans: Evidence[], span?: Evidence) => void;
  onAnswer: (decisionId: string, answer: string) => void;
}) {
  const [target, setTarget] = useState("");
  const [answer, setAnswer] = useState("");
  const [selection, setSelection] = useState<{ revisionId?: string; choice: Choice } | null>(null);
  const selected = selection?.revisionId === result.revisionId ? selection?.choice : undefined;
  const dependencies = inspectDependencies(result.dependencies);
  const revisable = result.requirements.filter(({ id }) => result.revisable?.includes(id));
  return <>
    <SectionHead title="Conflict review" description="Review the original wording and explicitly choose which commitment applies." />
    {!result.conflicts.length && <p>No open conflicts.</p>}
    {result.conflicts.map((conflict) => {
      const decisions = result.requirements.filter(({ id }) => conflict.requirementIds.includes(id));
      const choices = result.conflictChoices?.filter(({ conflictId }) => conflictId === conflict.id) ?? [];
      const impact = dependencies?.activities.filter(({ direct, indirect }) =>
        [...direct, ...indirect].some(({ requirementId }) => conflict.requirementIds.includes(requirementId))) ?? [];
      const roleFor = (span: Evidence) => decisions.flatMap((row) => commitmentEvidence(row, result) ?? [])
        .find((entry) => sameSpan(entry.span, span))?.role;
      return <article className="question conflict-review" key={conflict.id}>
        <h3>{decisions.map(({ description }) => description).join(" / ") || "Disputed commitment"}</h3>
        {distinctExplanations([conflict.explanation, ...result.risks.filter(({ requirementIds }) =>
          requirementIds.some((id) => conflict.requirementIds.includes(id))).map(({ explanation }) => explanation)])
          .map((explanation) => <p key={explanation}>{explanation}</p>)}
        {impact.length > 0 && <p>Blocked activities · {impact.map(({ node }) => node.label).join(", ")}</p>}
        <ul>{conflict.evidence.map((span, alternative) => {
          const choice = choices.find((item) => item.alternative === alternative);
          const label = choice?.action === "reject" ? "Keep existing commitment" :
            conflict.priorCommitment ? "Accept proposed commitment" : "Select this commitment";
          return <li key={`${span.sourceId}-${span.start}-${span.end}`}>
            <button type="button" className="text-link history-quote" onClick={() => onEvidence(conflict.evidence, span)}>
              {roleFor(span) ?? "Unresolved alternative"} · {span.sourceId === "request" ? "Original request" : "Client answer"} · “{span.quote}”
            </button>
            {choice && <button type="button" className="button button-outline button-small" disabled={busy}
              aria-pressed={selected === choice} onClick={() => setSelection({ revisionId: result.revisionId, choice })}>{label}</button>}
          </li>;
        })}</ul>
        {selected?.conflictId === conflict.id && <div className="inline-actions">
          <span>Selected · “{conflict.evidence[selected.alternative].quote}”</span>
          <button type="button" className="button button-primary button-small" disabled={busy}
            onClick={() => onChoose(selected)}>Confirm choice</button>
          <button type="button" className="text-link" disabled={busy} onClick={() => setSelection(null)}>Leave unresolved</button>
        </div>}
        {!choices.length && <p>Use the open client question to clarify these alternatives.</p>}
      </article>;
    })}
    {revisable.length > 0 && <form className="question conflict-review" onSubmit={(event) => {
      event.preventDefault();
      if (target && answer.trim()) { onAnswer(target, answer); }
    }}>
      <h3>Record a proposed change</h3>
      <label>Confirmed commitment<select value={target} disabled={busy} onChange={(event) => setTarget(event.target.value)}>
        <option value="">Choose a commitment</option>
        {revisable.map(({ id, description }) => <option key={id} value={id}>{description}</option>)}
      </select></label>
      <label>Client’s proposed wording<textarea value={answer} rows={3} maxLength={2_000} disabled={busy}
        onChange={(event) => setAnswer(event.target.value)} /></label>
      <button type="submit" className="button button-outline button-small" disabled={busy || !answer.trim() || !revisable.some(({ id }) => id === target)}>
        Review proposed change
      </button>
    </form>}
    {!!result.resolutions?.length && <details><summary>Recorded outcomes</summary>
      <ul>{result.resolutions.map((outcome, index) => <li key={index}>
        {outcome.reason} “{outcome.selected.quote}”
        {outcome.action === "reject" && outcome.alternatives.filter((span) => !sameSpan(span, outcome.selected)).map((span) =>
          <button key={`${span.sourceId}-${span.start}`} className="text-link history-quote" type="button"
            onClick={() => onEvidence(outcome.alternatives, span)}>Rejected proposal · “{span.quote}”</button>)}
      </li>)}</ul>
    </details>}
  </>;
}
