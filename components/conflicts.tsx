import { useState } from "react";
import { adjudicableCommitment } from "../lib/commitments";
import { commitmentEvidence, distinctExplanations, sameSpan } from "../lib/commitment-evidence";
import { inspectDependencies } from "../lib/dependency-graph";
import type { AnalysisResult, Evidence, Requirement } from "../lib/models";
import { SectionHead, type ShowEvidence } from "./results";

export type Choice = NonNullable<AnalysisResult["conflictChoices"]>[number];

function budgetDifference(prior: Requirement | undefined, proposed: Evidence | undefined, sources: AnalysisResult["sources"]) {
  if (prior?.category !== "budget" || !prior.evidence[0] || !proposed) return;
  const current = adjudicableCommitment(prior, prior.evidence[0], sources)?.values;
  const next = adjudicableCommitment(prior, proposed, sources, true)?.values;
  if (current?.length !== 1 || next?.length !== 1) return;
  const [before] = current;
  const [after] = next;
  if (!("unit" in before) || !("unit" in after) || before.unit !== after.unit) return;
  const cents = Number(after.cents - before.cents);
  if (!Number.isSafeInteger(cents)) return;
  return new Intl.NumberFormat(undefined, { style: "currency", currency: before.unit, signDisplay: "exceptZero" }).format(cents / 100);
}

export function Conflicts({ result, busy, cooling, onChoose, onEvidence, onAnswer, onQuestion }: {
  result: AnalysisResult; busy: boolean; cooling: boolean; onChoose: (choice: Choice) => void;
  onEvidence: ShowEvidence;
  onAnswer: (decisionId: string, answer: string) => void;
  onQuestion: (questionId: string) => void;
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
      const accept = choices.find(({ action }) => action === "accept");
      const difference = budgetDifference(conflict.priorCommitment, accept && conflict.evidence[accept.alternative], result.sources);
      const question = result.questions.find(({ requirementId, status }) => status === "open" && conflict.requirementIds.includes(requirementId));
      const roleFor = (span: Evidence) => decisions.flatMap((row) => commitmentEvidence(row, result) ?? [])
        .find((entry) => sameSpan(entry.span, span))?.role;
      return <article className="question conflict-review" key={conflict.id}>
        <h3>{decisions.map(({ description }) => description).join(" / ") || "Disputed commitment"}</h3>
        {distinctExplanations([conflict.explanation, ...result.risks.filter(({ requirementIds }) =>
          requirementIds.some((id) => conflict.requirementIds.includes(id))).map(({ explanation }) => explanation)])
          .map((explanation) => <p key={explanation}>{explanation}</p>)}
        {impact.length > 0 && <p>Blocked activities · {impact.map(({ node }) => node.label).join(", ")}</p>}
        <ul className="conflict-alternatives">{conflict.evidence.map((span, alternative) => {
          const choice = choices.find((item) => item.alternative === alternative);
          const label = choice?.action === "reject" ? "Keep existing commitment" :
            conflict.priorCommitment ? "Accept proposed commitment" : "Select this commitment";
          return <li key={`${span.sourceId}-${span.start}-${span.end}`}>
            <button type="button" className="text-link history-quote" onClick={() => onEvidence(conflict.evidence, span, roleFor(span) ?? "Unresolved alternative")}>
              {roleFor(span) ?? "Unresolved alternative"} · {span.sourceId === "request" ? "Original request" : "Client answer"} · “{span.quote}”
            </button>
            {choice && <button type="button" className="button button-outline button-small" disabled={busy}
              aria-pressed={selected === choice} onClick={() => setSelection({ revisionId: result.revisionId, choice })}>{label}</button>}
          </li>;
        })}</ul>
        {difference && <p className="comparison-readiness">Proposed budget difference · {difference}</p>}
        {selected?.conflictId === conflict.id && <div className="inline-actions">
          <span>Selected · “{conflict.evidence[selected.alternative].quote}”</span>
          <button type="button" className="button button-primary button-small" disabled={busy}
            onClick={() => onChoose(selected)}>Confirm choice</button>
          <button type="button" className="text-link" disabled={busy} onClick={() => setSelection(null)}>Leave unresolved</button>
        </div>}
        {!choices.length && (question
          ? <button type="button" className="text-link" onClick={() => onQuestion(question.id)}>Open client question</button>
          : <p>Confirm the competing values with the client before proceeding.</p>)}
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
      <button type="submit" className="button button-outline button-small" disabled={busy || cooling || !answer.trim() || !revisable.some(({ id }) => id === target)}>
        Review proposed change
      </button>
    </form>}
    {!!result.resolutions?.length && <details><summary>Recorded outcomes</summary>
      <ul>{result.resolutions.map((outcome, index) => <li key={index}>
        {outcome.reason} <button className="text-link history-quote" type="button"
          onClick={() => onEvidence(outcome.alternatives, outcome.selected, "Recorded decision")}>“{outcome.selected.quote}”</button>
        {outcome.action === "reject" && outcome.alternatives.filter((span) => !sameSpan(span, outcome.selected)).map((span) =>
          <button key={`${span.sourceId}-${span.start}`} className="text-link history-quote" type="button"
            onClick={() => onEvidence(outcome.alternatives, span, "Rejected proposal")}>Rejected proposal · “{span.quote}”</button>)}
      </li>)}</ul>
    </details>}
  </>;
}
