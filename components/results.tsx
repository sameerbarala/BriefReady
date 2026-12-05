import type { ReactNode } from "react";
import { ArrowUpRight, Check, CircleHelp, Copy, FileCheck2, Quote, TriangleAlert } from "lucide-react";
import { categoryLabel, MAX_ANSWER, type AnalysisResult, type Evidence, type Requirement } from "../lib/models";

export function Status({ status }: { status: Requirement["status"] }) {
  const Icon = { confirmed: Check, unclear: CircleHelp, missing: TriangleAlert }[status];
  return <span className={`status ${status}`}><Icon size={13} />{status}</span>;
}

export function SectionHead({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <div className="section-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{actions && <div className="section-actions">{actions}</div>}</div>;
}

export function Readiness({ result }: { result: AnalysisResult }) {
  const { readiness, title } = result;
  return <section className="panel readiness" aria-label="Project readiness">
    <div className="readiness-title"><div className="panel-icon"><FileCheck2 size={21} /></div><div>
      <p className="result-eyebrow">Analysis overview</p><h2>{title}</h2>
      {result.summary && <p className="result-summary">{result.summary}</p>}
    </div></div>
    <div className="readiness-meta">
      <div className="readiness-score"><strong>{readiness.percentage}%</strong><span>Project readiness</span></div>
      <div className="readiness-progress" role="progressbar" aria-label="Project readiness" aria-valuenow={readiness.percentage}>
        <span style={{ width: `${readiness.percentage}%` }} />
      </div>
      <div className="readiness-counts">
        {(["confirmed", "unclear", "missing"] as const).map((status) => <div key={status}><Status status={status} /><strong>{readiness[status]}</strong></div>)}
      </div>
    </div>
    <details className="score-details"><summary>How readiness is calculated</summary>
      <p>Readiness is a heuristic. Confirmed decisions count toward the score, while unclear and missing decisions leave their share open. High-impact decisions count for 3 points, medium for 2 and low for 1.</p>
      {!!readiness.reasons.length && <ul>{readiness.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul>}
      {!!readiness.actions.length && <><strong>Suggested next actions</strong><ul>{readiness.actions.map((action) => <li key={action}>{action}</li>)}</ul></>}
    </details>
  </section>;
}

type ShowEvidence = (spans: Evidence[], span?: Evidence) => void;

export function Quotes({ spans, onEvidence }: { spans: Evidence[]; onEvidence: ShowEvidence }) {
  return <div className="quotes">{spans.map((span, index) =>
    <button type="button" className="quote-link" key={`${span.sourceId}-${span.start}-${index}`}
      onClick={() => onEvidence(spans, span)}><Quote size={14} /><span>“{span.quote}”<small>{span.sourceId === "request" ? "Original request" : `Client answer ${span.sourceId.split("-").at(-1)}`}</small></span><ArrowUpRight size={14} />
    </button>)}</div>;
}

export function Requirements({ result, onEvidence }: { result: AnalysisResult; onEvidence: ShowEvidence }) {
  return <>
    <SectionHead title="Requirements" description="Check the source wording before using the analysis." />
    {!!result.conflicts.length && <div className="conflict-list">
      <h3><TriangleAlert size={17} /> Contradictions to review</h3>
      {result.conflicts.map((conflict) => <div key={conflict.id}><p>{conflict.explanation}</p><Quotes spans={conflict.evidence} onEvidence={onEvidence} /></div>)}
    </div>}
    {(["confirmed", "unclear", "missing"] as const).map((status) => {
      const rows = result.requirements.filter((row) => row.status === status);
      return <section className="decision-group" key={status} aria-label={`${status} requirements`}>
        <div className="group-heading"><Status status={status} /><span>{rows.length}</span></div>
        {rows.length ? rows.map((row) => <article className="decision" key={row.id} id={row.id}>
          <p className="decision-category">{categoryLabel[row.category]}{row.intent === "excluded" && " · Exclusion"}{row.intent === "optional" && " · Optional"}{row.intent === "future" && " · Future"}</p>
          <h3>{row.status === "confirmed" ? row.evidence.map(({ quote }) => quote).join(" / ") : row.description}</h3>
          {row.status === "missing" && <p>Not specified</p>}
          {row.status !== "confirmed" && row.explanation && <p>{row.explanation}</p>}
          {row.reviewReason && <p className="review-note"><TriangleAlert size={15} /> {row.reviewReason}</p>}
          <Quotes spans={row.evidence} onEvidence={onEvidence} />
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
      {risk.requirementIds.map((id) => <button key={id} className="text-link" type="button" onClick={() => onDecision(id)}>View source decision <ArrowUpRight size={14} /></button>)}
    </article>)}</div> : <p className="empty-line">No scope risks were identified in this draft.</p>}
  </>;
}

export function Checklist({ result, done, onToggle, onEvidence, onCopy }: {
  result: AnalysisResult; done: string[]; onToggle: (id: string) => void; onEvidence: ShowEvidence; onCopy: () => void;
}) {
  const candidates = result.requirements.filter(({ category, status, intent }) =>
    status !== "confirmed" && ["scope", "deliverables", "features", "integrations"].includes(category) && intent !== "excluded");
  return <>
    <SectionHead title="Deliverables checklist" description="Track the confirmed work and identify items that still need agreement."
      actions={<button className="button button-outline button-small" type="button" disabled={!result.deliverables.length} onClick={onCopy}><Copy size={15} /> Copy checklist</button>} />
    <div className="rows">{result.deliverables.length ? result.deliverables.map((item) => <article className="decision" key={item.id}>
      <label className={`check-row ${done.includes(item.id) ? "checked" : ""}`}><input type="checkbox" checked={done.includes(item.id)} onChange={() => onToggle(item.id)} />{item.description}</label>
      <Quotes spans={item.evidence} onEvidence={onEvidence} />
    </article>) : <p className="empty-line">No deliverables have been confirmed yet.</p>}</div>
    {!!candidates.length && <div className="potential"><h3>Potential deliverables and scope decisions</h3><ul>{candidates.map((row) => <li key={row.id}>{row.description}</li>)}</ul></div>}
  </>;
}

export function Questions({ result, answerKey, onAnswer, onSelect, onSubmit, answers, busy, onCopy }: {
  result: AnalysisResult; answerKey: string | null; onAnswer: (id: string, value: string) => void;
  onSelect: (id: string | null) => void; onSubmit: (id: string) => void; answers: Record<string, string>;
  busy: boolean; onCopy: (text?: string) => void;
}) {
  return <>
    <SectionHead title="Client questions" description="Ask the highest-impact questions first, then record the client’s answers."
      actions={<button className="button button-outline button-small" type="button" disabled={!result.questions.some(({ status }) => status === "open")} onClick={() => onCopy()}><Copy size={15} /> Copy open questions</button>} />
    <div className="rows">{result.questions.length ? result.questions.map((question) => <article className="decision question" key={question.id}>
      <div className="question-meta"><span className={`priority ${question.priority}`}>{question.priority} priority</span><span>{question.status === "open" ? "Open" : "Resolved"}</span></div>
      <h3>{question.text}</h3>
      <div className="inline-actions"><button className="text-link" type="button" onClick={() => onCopy(question.text)} aria-label={`Copy question: ${question.text}`}><Copy size={14} /> Copy question</button>
        {question.status === "open" && <button className="text-link" type="button" onClick={() => onSelect(answerKey === question.id ? null : question.id)} disabled={busy} aria-expanded={answerKey === question.id}>{answerKey === question.id ? "Close answer" : "Add client answer"}</button>}</div>
      {answerKey === question.id && <form className="answer-form" onSubmit={(event) => { event.preventDefault(); onSubmit(question.id); }}>
        <label htmlFor="client-answer">Client answer</label>
        <textarea id="client-answer" value={answers[question.id] ?? ""} rows={3} maxLength={MAX_ANSWER} disabled={busy}
          onChange={(event) => onAnswer(question.id, event.target.value)} placeholder="Paste the client’s exact answer" />
        <button type="submit" className="button button-primary button-small" disabled={busy || !answers[question.id]?.trim()}>Update brief <ArrowUpRight size={15} /></button>
      </form>}
    </article>) : <p className="empty-line">No client questions were identified.</p>}</div>
    {!!result.clarifications.length && <div className="potential">
      <h3>Client answer history</h3><ol>{result.clarifications.map((entry) => <li key={entry.id}>
        <strong>{entry.question}</strong><p>{entry.text}</p><span className="priority">{entry.outcome === "conflict" ? "Needs conflict review" : entry.outcome === "open" ? "Still open" : "Resolved"}</span>
      </li>)}</ol>
    </div>}
  </>;
}
