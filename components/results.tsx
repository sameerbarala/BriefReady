import { useState, type ReactNode } from "react";
import { ArrowUpRight, Check, CircleHelp, Copy, FileCheck2, Quote, TriangleAlert } from "lucide-react";
import { supportedText } from "../lib/analysis";
import { budgetMeaning } from "../lib/budget-meaning";
import { commitmentEvidence, distinctExplanations } from "../lib/commitment-evidence";
import { plainDescription } from "../lib/decisions";
import { auditVerdictSchema, categoryLabel, isSemanticallyRejected, MAX_ANSWER, type AnalysisResult, type Evidence, type Requirement } from "../lib/models";

export function Status({ status }: { status: Requirement["status"] }) {
  const Icon = { confirmed: Check, unclear: CircleHelp, missing: TriangleAlert }[status];
  return <span className={`status ${status}`}><Icon size={13} />{status}</span>;
}

export function SectionHead({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <div className="section-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{actions && <div className="section-actions">{actions}</div>}</div>;
}

export function Readiness({ result, onSource }: { result: AnalysisResult; onSource: () => void }) {
  const { readiness, title } = result;
  return <section className="panel readiness" aria-label="Project readiness">
    <div className="readiness-title"><div className="panel-icon"><FileCheck2 size={21} /></div><div>
      <p className="result-eyebrow">Analysis overview</p><h2>{title}</h2>
      {result.summary && <p className="result-summary">{result.summary}</p>}
    </div></div>
    <div className="readiness-meta">
      <div className="readiness-score"><strong>{readiness.percentage}%</strong><span>Project readiness</span></div>
      <div className="readiness-progress" role="progressbar" aria-label="Project readiness" aria-valuenow={readiness.percentage} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${readiness.percentage}%` }} />
      </div>
      <div className="readiness-counts">
        {(["confirmed", "unclear", "missing"] as const).map((status) => <div key={status}><Status status={status} /><strong>{readiness[status]}</strong></div>)}
      </div>
    </div>
    <div className="readiness-tools"><details className="score-details"><summary>How readiness is calculated</summary>
      <p>Readiness is an estimate based on the decisions identified. It divides confirmed decision weight by the total weight of unique decisions. High-impact decisions carry 3 points, medium 2 and low 1.</p>
      {!!readiness.reasons.length && <ul>{readiness.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul>}
      {!!readiness.actions.length && <><strong>Suggested next actions</strong><ul>{readiness.actions.map((action) => <li key={action}>{action}</li>)}</ul></>}
    </details><button type="button" className="text-link source-jump" onClick={onSource}><Quote size={15} /> View source text</button></div>
  </section>;
}

type ShowEvidence = (spans: Evidence[], span?: Evidence) => void;

export function Quotes({ spans, onEvidence, roles }: { spans: Evidence[]; onEvidence: ShowEvidence; roles?: string[] }) {
  return spans.length > 0 && <div className="quotes">{spans.map((span, index) =>
    <button type="button" className="quote-link" key={`${span.sourceId}-${span.start}-${index}`}
      onClick={() => onEvidence(spans, span)}><Quote size={14} /><span>“{span.quote}”<small>{span.sourceId === "request" ? "Original request" : `Client answer ${span.sourceId.split("-").at(-1)}`}{roles?.[index] && ` · ${roles[index]}`}</small></span><ArrowUpRight size={14} />
    </button>)}</div>;
}

export function DecisionEvidence({ row, context, onEvidence, fallback = row.evidence }: {
  row: Requirement; context: Pick<AnalysisResult, "conflicts" | "resolutions">; onEvidence: ShowEvidence; fallback?: Evidence[];
}) {
  const entries = commitmentEvidence(row, context);
  if (!entries) return <Quotes spans={fallback} onEvidence={onEvidence} />;
  const active = context.conflicts.find(({ requirementIds }) => requirementIds.includes(row.id))?.priorCommitment ??
    (row.status === "confirmed" ? row : undefined);
  const current = entries.filter(({ role }) => role === "Active commitment");
  const pending = entries.filter(({ role }) => role === "Pending proposal" || role === "Unresolved alternative");
  const historical = entries.filter((entry) => !current.includes(entry) && !pending.includes(entry));
  const quotes = (group: typeof entries) =>
    <Quotes spans={group.map(({ span }) => span)} roles={group.map(({ role }) => role)} onEvidence={onEvidence} />;
  return <>
    {active && current.length > 0 && <p><strong>Active commitment · {supportedText(active)}</strong></p>}
    {quotes([...current, ...pending])}
    {historical.length > 0 && <details><summary>Historical evidence</summary>{quotes(historical)}</details>}
  </>;
}

const auditLabels = {
  supported: "Supported", partial: "Partially supported", unsupported: "Unsupported", not_verified: "Not verified",
} satisfies Record<NonNullable<Requirement["semanticAudit"]>["verdict"], string>;

export function SemanticAudit({ result, onEvidence, onDecision }: {
  result: AnalysisResult; onEvidence: ShowEvidence; onDecision: (id: string) => void;
}) {
  const [filter, setFilter] = useState<keyof typeof auditLabels | "all">("all");
  const grounded = result.requirements.filter(({ evidence }) => evidence.length);
  const verdictFor = (row: Requirement) => row.semanticAudit?.verdict ?? "not_verified";
  const rows = grounded.filter((row) => filter === "all" || verdictFor(row) === filter);
  return <>
    <SectionHead title="Semantic evidence audit" description="Review whether each claim follows from its source. Check the full request for decisions the analysis may have missed." />
    <div className="requirement-filters" role="group" aria-label="Filter by semantic verdict">
      <button className="filter-button" type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
        Grounded claims <span>{grounded.length}</span>
      </button>
      {auditVerdictSchema.options.map((verdict) => <button key={verdict} className="filter-button" type="button"
        aria-pressed={filter === verdict} onClick={() => setFilter(verdict)}>
        {auditLabels[verdict]} <span>{grounded.filter((row) => verdictFor(row) === verdict).length}</span>
      </button>)}
    </div>
    {rows.length ? <div className="rows">{rows.map((row) => {
      const audit = row.semanticAudit;
      const evidence = audit?.availability === "completed" && audit.evidenceIndices?.length
        ? audit.evidenceIndices.flatMap((index) => row.evidence[index] ? [row.evidence[index]] : [])
        : row.evidence;
      const correction = audit?.suggestedEvidenceIndex === undefined ? undefined : row.evidence[audit.suggestedEvidenceIndex];
      return <article className="decision" key={row.id}>
        <h3>{plainDescription(row)}</h3>
        <p><strong>{auditLabels[verdictFor(row)]}</strong>{(audit?.needsReview ?? true) && " · Human review required"}</p>
        {audit && !["none", "unavailable"].includes(audit.issue) && <p>Issue · {audit.issue.replaceAll("_", " ")}</p>}
        <p>{audit?.explanation ?? "This analysis has no semantic verdict for this claim."}</p>
        {audit?.availability === "unavailable" && isSemanticallyRejected(audit) && <p>The latest verification was unavailable.</p>}
        {correction && <p><strong>Suggested source wording</strong> · {correction.quote}</p>}
        <DecisionEvidence row={row} context={result} fallback={evidence} onEvidence={onEvidence} />
        <button className="text-link" type="button" onClick={() => onDecision(row.id)}>Review requirement <ArrowUpRight size={14} /></button>
      </article>;
    })}</div> : <p className="empty-line">No claims in this view.</p>}
  </>;
}

export function Requirements({ result, onEvidence, decisionJump }: {
  result: AnalysisResult; onEvidence: ShowEvidence; decisionJump: string | null;
}) {
  const [filter, setFilter] = useState<Requirement["status"] | "all">("all");
  return <>
    <SectionHead title="Requirements" description="Check the source wording before using the analysis." />
    <div className="requirement-filters" role="group" aria-label="Filter by classification">
      {(["all", "confirmed", "unclear", "missing"] as const).map((status) =>
        <button type="button" key={status} className="filter-button" aria-pressed={filter === status}
          onClick={() => setFilter(status)}>
          {status === "all" ? "All decisions" : status}{" "}
          <span>{status === "all" ? result.requirements.length : result.readiness[status]}</span>
        </button>)}
    </div>
    {!!result.conflicts.length && <div className="conflict-list">
      <h3><TriangleAlert size={17} /> Contradictions to review</h3>
      {result.conflicts.map((conflict) => <div key={conflict.id}><p>{conflict.explanation}</p><Quotes spans={conflict.evidence} onEvidence={onEvidence} /></div>)}
    </div>}
    {(["confirmed", "unclear", "missing"] as const).map((status) => {
      if (filter !== "all" && filter !== status) return null;
      const rows = result.requirements.filter((row) => row.status === status);
      return <section className="decision-group" key={status} aria-label={`${status} requirements`}>
        <div className="group-heading"><Status status={status} /><span>{rows.length}</span></div>
        {rows.length ? rows.map((row) => <article className={`decision${row.id === decisionJump ? " decision-selected" : ""}`} key={row.id} id={row.id} tabIndex={-1}>
          <div className="decision-meta"><h3>{plainDescription(row)}</h3><p className="decision-category">{categoryLabel[row.category]}{row.category === "budget" && row.evidence[0] &&
            (row.scopeQualifier === "maximum_budget" ? " · Maximum budget" : !row.currentEvidenceCount && budgetMeaning(row.evidence[0].quote)
              ? ` · ${budgetMeaning(row.evidence[0].quote)}` : "")}{row.scopeQualifier === "conditional" && " · Conditional"}{row.scopeQualifier === "preference" && " · Preference"}{row.intent === "excluded" && " · Exclusion"}{row.intent === "optional" && " · Optional"}{row.intent === "future" && " · Future"}</p></div>
          {!!row.evidence.length && <p>Semantic audit · {auditLabels[row.semanticAudit?.verdict ?? "not_verified"]}</p>}
          {distinctExplanations([row.status !== "confirmed" ? row.explanation : "", row.reviewReason ?? ""])
            .filter((text) => !result.conflicts.some(({ requirementIds, explanation }) => requirementIds.includes(row.id) &&
              distinctExplanations([explanation, text]).length === 1))
            .map((text) => <p className="review-note" key={text}><TriangleAlert size={15} /> {text}</p>)}
          <DecisionEvidence row={row} context={result} onEvidence={onEvidence} />
        </article>) : <p className="empty-line">No {status} decisions identified.</p>}
      </section>;
    })}
  </>;
}

export function Risks({ result, onDecision }: { result: AnalysisResult; onDecision: (id: string) => void }) {
  return <><SectionHead title="Scope risks" description="Open decisions that could change the work, timeline or cost." />
    {result.risks.length ? <div className="rows">{result.risks.map((risk) => <article className="decision" key={risk.requirementIds[0]}>
      <span className={`priority ${risk.severity}`}>{risk.severity} impact</span>
      <h3>{risk.title}</h3><p>{risk.explanation}</p><p><strong>Next action</strong> {risk.action}</p>
      {risk.requirementIds.map((id) => <button key={id} className="text-link" type="button" onClick={() => onDecision(id)}>Review decision <ArrowUpRight size={14} /></button>)}
    </article>)}</div> : <p className="empty-line">No scope risks were identified in this draft.</p>}
  </>;
}

export function Checklist({ result, done, onToggle, onEvidence, onCopy }: {
  result: AnalysisResult; done: string[]; onToggle: (id: string) => void; onEvidence: ShowEvidence; onCopy: () => void;
}) {
  const completed = result.deliverables.filter(({ id }) => done.includes(id)).length;
  const exclusions = result.requirements.filter(({ status, intent, category }) => status === "confirmed" &&
    (intent === "excluded" || category === "constraints"));
  const candidates = result.requirements.filter(({ category, status, intent, semanticAudit }) =>
    status !== "confirmed" && !isSemanticallyRejected(semanticAudit) && ["scope", "deliverables", "features", "integrations"].includes(category) && intent !== "excluded");
  return <>
    <SectionHead title="Deliverables checklist" description="Track the confirmed work and identify items that still need agreement."
      actions={<button className="button button-outline button-small" type="button" disabled={!result.deliverables.length} onClick={onCopy}><Copy size={15} /> Copy checklist</button>} />
    {result.deliverables.length > 0 && <div className="checklist-meter">
      <span><strong>{completed} of {result.deliverables.length}</strong> completed</span>
      <progress value={completed} max={result.deliverables.length} aria-label="Deliverables completed" />
    </div>}
    <div className="rows">{result.deliverables.length ? result.deliverables.map((item) => <article className="decision" key={item.id}>
      <label className={`check-row ${done.includes(item.id) ? "checked" : ""}`}><input type="checkbox" checked={done.includes(item.id)} onChange={() => onToggle(item.id)} />{item.description}</label>
      {result.requirements.find(({ id }) => id === item.requirementId)?.semanticAudit?.verdict === "not_verified" &&
        <p>Semantic verification unavailable · Review the source</p>}
      <Quotes spans={item.evidence} onEvidence={onEvidence} />
    </article>) : <p className="empty-line">No deliverables have been confirmed yet.</p>}</div>
    {!!candidates.length && <div className="potential"><h3>Scope decisions to confirm</h3><ul>{candidates.map((row) => <li key={row.id}>{row.description}</li>)}</ul></div>}
    {!!exclusions.length && <div className="potential"><h3>Constraints and exclusions</h3>
      <ul>{exclusions.map((row) => <li key={row.id}>{row.evidence.map(({ quote }) => quote).join(" / ")}</li>)}</ul>
    </div>}
  </>;
}

export function Questions({ result, answerKey, onAnswer, onSelect, onSubmit, answers, busy, onCopy, onDecision, onEvidence }: {
  result: AnalysisResult; answerKey: string | null; onAnswer: (id: string, value: string) => void;
  onSelect: (id: string | null) => void; onSubmit: (id: string) => void; answers: Record<string, string>;
  busy: boolean; onCopy: (text?: string) => void; onDecision: (id: string) => void; onEvidence: ShowEvidence;
}) {
  return <>
    <SectionHead title="Client questions" description="Ask the highest-impact questions first, then record the client’s answers."
      actions={<button className="button button-outline button-small" type="button" disabled={!result.questions.some(({ status }) => status === "open")} onClick={() => onCopy()}><Copy size={15} /> Copy open questions</button>} />
    {!!result.clarifications.length && <div className="potential recorded-answers">
      <h3>Recorded client answers</h3><ol>{result.clarifications.map((entry) => {
        const outcome = result.resolutions?.findLast(({ alternatives }) => alternatives.some(({ sourceId }) => sourceId === entry.id));
        const approved = result.resolutions?.some(({ selected }) => selected.sourceId === entry.id);
        const reviewed = outcome && (approved
          ? outcome.selected.sourceId === entry.id ? "Accepted proposal" : "Previously approved commitment"
          : outcome.action === "reject" ? "Rejected proposal" : "Unselected proposal");
        return <li key={entry.id}>
          <strong>{entry.question}</strong><p>{entry.text}</p><span className="priority">{reviewed ||
            (entry.outcome === "conflict" ? "Needs conflict review" : entry.outcome === "open" ? "Still open" : entry.outcome === "review" ? "Needs evidence review" : "Resolved")}</span>
        </li>;
      })}</ol>
    </div>}
    <div className="rows">{result.questions.length ? result.questions.map((question) => {
      const related = result.requirements.find(({ id }) => id === question.requirementId);
      return <article className="decision question" key={question.id}>
        <div className="question-meta"><span className={`priority ${question.priority}`}>{question.priority} priority</span><span>{question.status === "open" ? "Open" : "Resolved"}</span></div>
        <h3>{question.text}</h3>
        {related?.explanation && <p>{related.explanation}</p>}
        {question.status === "resolved" && related && <DecisionEvidence row={related} context={result} onEvidence={onEvidence} />}
        <div className="inline-actions"><button className="text-link" type="button" onClick={() => onCopy(question.text)} aria-label={`Copy question: ${question.text}`}><Copy size={14} /> Copy question</button>
          <button className="text-link" type="button" onClick={() => onDecision(question.requirementId)}>Related decision <ArrowUpRight size={14} /></button>
          {question.status === "open" && <button className="text-link" type="button" onClick={() => onSelect(answerKey === question.id ? null : question.id)} disabled={busy} aria-expanded={answerKey === question.id}>{answerKey === question.id ? "Close answer" : "Add client answer"}</button>}</div>
        {answerKey === question.id && <form className="answer-form" onSubmit={(event) => { event.preventDefault(); onSubmit(question.id); }}>
          <label htmlFor="client-answer">Client answer</label>
          <textarea id="client-answer" value={answers[question.id] ?? ""} rows={3} maxLength={MAX_ANSWER} disabled={busy}
            onChange={(event) => onAnswer(question.id, event.target.value)} placeholder="Paste the client’s exact answer" />
          <button type="submit" className="button button-primary button-small" disabled={busy || !answers[question.id]?.trim()}>Update brief <ArrowUpRight size={15} /></button>
        </form>}
      </article>;
    }) : <p className="empty-line">No client questions were identified.</p>}</div>
  </>;
}
