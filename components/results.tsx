import { isExplicitPermissionConstraint, permissionRestrictionEvidence } from "../lib/permission-coverage";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, Check, CircleHelp, Copy, Quote, Search, TriangleAlert } from "lucide-react";
import { isNonCurrentScope, supportedText } from "../lib/analysis";
import { budgetMeaning } from "../lib/budget-meaning";
import { commitmentEvidence, distinctExplanations } from "../lib/commitment-evidence";
import { deliverableLabel, plainDescription } from "../lib/decisions";
import { inspectDependencies } from "../lib/dependency-graph";
import { auditVerdictSchema, categoryLabel, isSemanticallyRejected, MAX_ANSWER, verificationPending, type AnalysisResult, type Evidence, type Requirement } from "../lib/models";

export function Status({ status }: { status: Requirement["status"] }) {
  const Icon = { confirmed: Check, unclear: CircleHelp, missing: TriangleAlert }[status];
  return <span className={`status ${status}`}><Icon size={13} />{status}</span>;
}

export function SectionHead({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <div className="section-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{actions && <div className="section-actions">{actions}</div>}</div>;
}

export function Readiness({ result }: { result: AnalysisResult }) {
  const { readiness } = result;
  return <section className="panel readiness" aria-label="Project readiness">
    <div className="readiness-meta">
      <div className="readiness-score"><strong>{readiness.percentage}%</strong><span>{readiness.pendingVerification ? "Provisional project readiness" : "Project readiness"}</span></div>
      <div className="readiness-progress" role="progressbar" aria-label={readiness.pendingVerification ? "Provisional project readiness" : "Project readiness"} aria-valuenow={readiness.percentage} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${readiness.percentage}%` }} />
      </div>
      {readiness.pendingVerification && <p>{readiness.pendingVerification} current-scope decisions await verification.</p>}
      <div className="readiness-counts">
        {(["confirmed", "unclear", "missing"] as const).map((status) => <div key={status}><Status status={status} /><strong>{readiness[status]}</strong></div>)}
      </div>
    </div>
    <div className="readiness-tools"><details className="score-details"><summary>How readiness is calculated</summary>
      <p>Readiness is an estimate based on the decisions identified. It divides confirmed current-scope decision weight by the total weight of current-scope decisions. High-impact decisions carry 3 points, medium 2 and low 1.</p>
      {!!readiness.reasons.length && <ul>{readiness.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul>}
      {!!readiness.actions.length && <><strong>Suggested next actions</strong><ul>{readiness.actions.map((action) => <li key={action}>{action}</li>)}</ul></>}
    </details></div>
  </section>;
}

export type ShowEvidence = (spans: Evidence[], span?: Evidence, role?: string, decisionId?: string) => void;

export function Quotes({ spans, onEvidence, roles }: { spans: Evidence[]; onEvidence: ShowEvidence; roles?: string[] }) {
  return spans.length > 0 && <div className="quotes">{spans.map((span, index) =>
    <button type="button" className="quote-link" key={`${span.sourceId}-${span.start}-${index}`}
      onClick={() => onEvidence(spans, span, roles?.[index])}><Quote size={14} /><span>“{span.quote}”<small>{span.sourceId === "request" ? "Original request" : `Client answer ${span.sourceId.split("-").at(-1)}`}{roles?.[index] && ` · ${roles[index]}`}</small></span><ArrowUpRight size={14} />
    </button>)}</div>;
}

export function DecisionEvidence({ row, context, onEvidence, fallback = row.evidence }: {
  row: Requirement; context: Pick<AnalysisResult, "conflicts" | "resolutions">; onEvidence: ShowEvidence; fallback?: Evidence[];
}) {
  const entries = commitmentEvidence(row, context);
  const permission = permissionRestrictionEvidence(row);
  const inspect: ShowEvidence = (spans, span, role = "Current requirement evidence") => onEvidence(spans, span, role, row.id);
  if (permission) {
    const disputed = row.status !== "confirmed" || context.conflicts.some(({ requirementIds }) => requirementIds.includes(row.id));
    return <Quotes spans={[permission.supporting, permission.broader]} roles={[
      disputed ? "Exclusive restriction under review" : "Specific restriction",
      "Broader conflicting wording",
    ]} onEvidence={inspect} />;
  }
  if (!entries) {
    const recent = row.currentEvidenceCount;
    if (!recent || row.evidence.length <= recent) return <Quotes spans={fallback} onEvidence={inspect} />;
    return <><Quotes spans={row.evidence.slice(0, recent)} onEvidence={inspect} />
      <details><summary>Historical evidence</summary><Quotes spans={row.evidence.slice(recent)}
        roles={row.evidence.slice(recent).map(() => "Historical evidence")} onEvidence={inspect} /></details></>;
  }
  const active = context.conflicts.find(({ requirementIds }) => requirementIds.includes(row.id))?.priorCommitment ??
    (row.status === "confirmed" ? row : undefined);
  const current = entries.filter(({ role }) => role === "Active commitment");
  const pending = entries.filter(({ role }) => role === "Pending proposal" || role === "Unresolved alternative");
  const historical = entries.filter((entry) => !current.includes(entry) && !pending.includes(entry));
  const quotes = (group: typeof entries) =>
    <Quotes spans={group.map(({ span }) => span)} roles={group.map(({ role }) => role)} onEvidence={inspect} />;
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
        <div className="audit-status"><span className={`status verdict-${verdictFor(row)}`}>{auditLabels[verdictFor(row)]}</span>
          {(audit?.needsReview ?? true) && <span>Human review required</span>}</div>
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

export function Requirements({ result, onEvidence, decisionJump, onDismissJump }: {
  result: AnalysisResult; onEvidence: ShowEvidence; decisionJump: string | null; onDismissJump: () => void;
}) {
  const [filter, setFilter] = useState<Requirement["status"] | "all">("all");
  const [category, setCategory] = useState<Requirement["category"] | "all">("all");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const categories = [...new Set(result.requirements.map((row) => row.category))];
  const search = query.trim().toLocaleLowerCase();
  const matching = result.requirements.filter((row) => row.id === decisionJump ||
    ((category === "all" || row.category === category) && (!search ||
      [plainDescription(row), categoryLabel[row.category], ...row.evidence.map(({ quote }) => quote)]
        .some((text) => text.toLocaleLowerCase().includes(search)))));
  const visible = matching.filter((row) => filter === "all" || row.status === filter || row.id === decisionJump);
  return <>
    <SectionHead title="Requirements" description="Check the source wording before using the analysis." />
    <div className="requirement-filters" role="group" aria-label="Filter by classification">
      {(["all", "confirmed", "unclear", "missing"] as const).map((status) =>
        <button type="button" key={status} className="filter-button" aria-pressed={filter === status}
          onClick={() => { onDismissJump(); setFilter(status); }}>
          {status === "all" ? "All decisions" : status}{" "}
          <span>{status === "all" ? result.requirements.length : result.readiness[status]}</span>
        </button>)}
    </div>
    <div className="requirement-search">
      <label><Search size={16} aria-hidden="true" /><span className="sr-only">Search requirements</span>
        <input type="search" value={query} placeholder="Search requirements" onChange={(event) => { onDismissJump(); setQuery(event.target.value); }} />
      </label>
      <label><span className="sr-only">Requirement category</span><select value={category}
        onChange={(event) => { onDismissJump(); setCategory(event.target.value as typeof category); }}>
        <option value="all">All categories</option>
        {categories.map((value) => <option value={value} key={value}>{categoryLabel[value]}</option>)}
      </select></label>
    </div>
    <p className="results-count" role="status">{visible.length} of {result.requirements.length} decisions</p>
    {!!result.conflicts.length && !search && category === "all" && <div className="conflict-list">
      <h3><TriangleAlert size={17} /> Contradictions to review</h3>
      {result.conflicts.map((conflict) => <div key={conflict.id}><p>{conflict.explanation}</p><Quotes spans={conflict.evidence} onEvidence={onEvidence} /></div>)}
    </div>}
    {(["confirmed", "unclear", "missing"] as const).map((status) => {
      const rows = visible.filter((row) => row.status === status);
      if (filter !== "all" && filter !== status && !rows.length) return null;
      return <section className="decision-group" key={status} aria-label={`${status} requirements`}>
        <div className="group-heading"><Status status={status} /><span>{rows.length}</span></div>
        {rows.length ? rows.map((row) => {
          const expanded = row.id === decisionJump || !collapsed.includes(row.id);
          const explanations = distinctExplanations([row.status !== "confirmed" ? row.explanation : "", row.reviewReason ?? ""])
            .filter((text) => !result.conflicts.some(({ requirementIds, explanation }) => requirementIds.includes(row.id) &&
              distinctExplanations([explanation, text]).length === 1));
          const hasDetails = row.evidence.length > 0 || explanations.length > 0;
          return <article className={`decision${row.id === decisionJump ? " decision-selected" : ""}`} key={row.id} id={row.id} tabIndex={-1}>
          <div className="decision-meta"><h3>{plainDescription(row)}</h3><div className="decision-controls"><p className="decision-category">{categoryLabel[row.category]}{row.category === "budget" && row.evidence[0] &&
            (row.scopeQualifier === "maximum_budget" ? " · Maximum budget" : !row.currentEvidenceCount && budgetMeaning(row.evidence[0].quote)
              ? ` · ${budgetMeaning(row.evidence[0].quote)}` : "")}{row.scopeQualifier === "conditional" && " · Conditional"}{row.scopeQualifier === "preference" && " · Preference"}{row.intent === "excluded" && " · Exclusion"}{row.intent === "optional" && " · Optional"}{row.intent === "future" && " · Future"}</p>
          {hasDetails && <button className="text-link requirement-toggle" type="button" aria-expanded={expanded}
            aria-controls={`details-${row.id}`} onClick={() => {
              onDismissJump();
              setCollapsed((current) => expanded ? [...current.filter((id) => id !== row.id), row.id]
                : current.filter((id) => id !== row.id));
            }}>{expanded ? "Hide details" : "Show details"}</button>}</div></div>
          {hasDetails && <div id={`details-${row.id}`} hidden={!expanded}>
          {!!row.evidence.length && <p className="requirement-audit">Semantic audit · {auditLabels[row.semanticAudit?.verdict ?? "not_verified"]}</p>}
          {explanations.map((text) => <p className="review-note" key={text}><TriangleAlert size={15} /> {text}</p>)}
          <DecisionEvidence row={row} context={result} onEvidence={onEvidence} />
          </div>}
        </article>;
        }) : <p className="empty-line">No {status} decisions match this view.</p>}
      </section>;
    })}
  </>;
}

const priorityOrder = { high: 0, medium: 1, low: 2 };

export function Risks({ result, onDecision, onQuestion }: {
  result: AnalysisResult; onDecision: (id: string) => void; onQuestion: (id: string) => void;
}) {
  const risks = result.risks.toSorted((left, right) => priorityOrder[left.severity] - priorityOrder[right.severity]);
  return <><SectionHead title="Scope risks" description="Open decisions that could change the work, timeline or cost." />
    {risks.length ? <div className="rows risks-register">{risks.map((risk) => <article className={`decision risk-${risk.severity}`} key={risk.requirementIds.join(":")}>
      <span className={`priority ${risk.severity}`}>{risk.severity} impact</span>
      <h3>{risk.title}</h3><p>{risk.explanation}</p><p><strong>Next action</strong> {risk.action}</p>
      <div className="inline-actions">{risk.requirementIds.map((id) => <button key={id} className="text-link" type="button" onClick={() => onDecision(id)}>Review decision <ArrowUpRight size={14} /></button>)}
        {result.questions.filter(({ requirementId, status }) => status === "open" && risk.requirementIds.includes(requirementId))
          .map(({ id }) => <button key={id} className="text-link" type="button" onClick={() => onQuestion(id)}>Open client question</button>)}
      </div>
    </article>)}</div> : <p className="empty-line">No scope risks were identified in this draft.</p>}
  </>;
}

export function Checklist({ result, done, onToggle, onEvidence, onCopy }: {
  result: AnalysisResult; done: string[]; onToggle: (id: string) => void; onEvidence: ShowEvidence; onCopy: () => void;
}) {
  const completed = result.deliverables.filter(({ id }) => done.includes(id)).length;
  const exclusions = result.requirements.filter(({ status, intent, category }) => status === "confirmed" &&
    (intent === "excluded" || (intent === "required" && category === "constraints")));
  const candidates = result.requirements.filter((row) =>
    row.status !== "confirmed" && !isNonCurrentScope(row, result.sources) && !isSemanticallyRejected(row.semanticAudit) &&
    ["scope", "deliverables", "features", "integrations", "acceptance"].includes(row.category) && row.intent !== "excluded");
  const renderItems = (quality: boolean) => result.deliverables.filter(({ qualityCheck }) => Boolean(qualityCheck) === quality)
    .map((item) => <article className="decision" key={item.id}>
      <label className={`check-row ${done.includes(item.id) ? "checked" : ""}`}><input type="checkbox" checked={done.includes(item.id)}
        onChange={() => onToggle(item.id)} />{quality ? item.description : deliverableLabel(item.description)}</label>
      {result.requirements.find(({ id }) => id === item.requirementId)?.semanticAudit?.verdict === "not_verified" &&
        <p>Semantic verification unavailable · Review the source</p>}
      <Quotes spans={item.evidence} onEvidence={(spans, span) => onEvidence(spans, span, undefined, item.requirementId)} />
    </article>);
  const mandatory = renderItems(false);
  const checks = renderItems(true);
  const deferred = [
    { intent: "optional", title: "Optional features" },
    { intent: "future", title: "Future considerations" },
  ] as const;
  return <>
    <SectionHead title="Deliverables checklist" description="Track the confirmed work and identify items that still need agreement."
      actions={<button className="button button-outline button-small" type="button" disabled={!result.deliverables.length} onClick={onCopy}><Copy size={15} /> Copy checklist</button>} />
    {result.deliverables.length > 0 && <div className="checklist-meter">
      <span><strong>{completed} of {result.deliverables.length}</strong> completed</span>
      <progress value={completed} max={result.deliverables.length} aria-label="Checklist items completed" />
    </div>}
    <section className="rows decision-group" aria-label="Mandatory deliverables">
      <h3 className="subsection-title">Mandatory deliverables</h3>
      {mandatory.length ? mandatory : <p className="empty-line">No deliverables have been confirmed yet.</p>}
    </section>
    {checks.length > 0 && <section className="rows decision-group" aria-label="Required quality checks">
      <h3 className="subsection-title">Required quality checks</h3>{checks}
    </section>}
    {!!candidates.length && <div className="potential"><h3>Scope decisions to confirm</h3><ul>{candidates.map((row) => <li key={row.id}>{plainDescription(row)}{verificationPending(row) && " · Verification pending"}</li>)}</ul></div>}
    {deferred.map(({ intent, title }) => {
      const rows = result.requirements.filter((row) => row.status === "confirmed" && row.intent === intent);
      return rows.length > 0 && <section className="potential" aria-label={title} key={intent}><h3>{title}</h3>
        <ul>{rows.map((row) => <li key={row.id}>{plainDescription(row)}<DecisionEvidence row={row} context={result} onEvidence={onEvidence} /></li>)}</ul>
      </section>;
    })}
    {!!exclusions.length && <div className="potential"><h3>Constraints and exclusions</h3>
      <ul>{exclusions.map((row) => <li key={row.id}>{supportedText(row)}
        {isExplicitPermissionConstraint(row) && <DecisionEvidence row={row} context={result} onEvidence={onEvidence} />}
      </li>)}</ul>
    </div>}
  </>;
}

export function Questions({ result, answerKey, onAnswer, onSelect, onSubmit, onVerify, answers, busy, onCopy, onDecision, onEvidence }: {
  result: AnalysisResult; answerKey: string | null; onAnswer: (id: string, value: string) => void;
  onSelect: (id: string | null) => void; onSubmit: (id: string) => void; answers: Record<string, string>;
  onVerify: (answerId: string) => void; busy: boolean; onCopy: (text?: string) => void; onDecision: (id: string) => void; onEvidence: ShowEvidence;
}) {
  const dependencies = useMemo(() => inspectDependencies(result.dependencies), [result.dependencies]);
  const [questionFilter, setQuestionFilter] = useState<"all" | "open" | "resolved">("all");
  const questions = result.questions.filter(({ status }) => questionFilter === "all" || status === questionFilter).toSorted((left, right) =>
    Number(left.status !== "open") - Number(right.status !== "open") || priorityOrder[left.priority] - priorityOrder[right.priority]);
  return <>
    <SectionHead title="Client questions" description="Ask the highest-impact questions first, then record the client’s answers."
      actions={<button className="button button-outline button-small" type="button" disabled={!result.questions.some(({ status }) => status === "open")} onClick={() => onCopy()}><Copy size={15} /> Copy open questions</button>} />
    <div className="requirement-filters" role="group" aria-label="Filter client questions">
      {(["all", "open", "resolved"] as const).map((status) => <button key={status} className="filter-button" type="button"
        aria-pressed={questionFilter === status} onClick={() => setQuestionFilter(status)}>
        {status} <span>{result.questions.filter((question) => status === "all" || question.status === status).length}</span>
      </button>)}
    </div>
    {!!result.clarifications.length && <div className="potential recorded-answers">
      <h3>Recorded client answers</h3><ol>{result.clarifications.map((entry) => {
        const outcome = result.resolutions?.findLast(({ alternatives }) => alternatives.some(({ sourceId }) => sourceId === entry.id));
        const approved = result.resolutions?.some(({ selected }) => selected.sourceId === entry.id);
        const reviewed = outcome && (approved
          ? outcome.selected.sourceId === entry.id ? "Accepted proposal" : "Previously approved commitment"
          : outcome.action === "reject" ? "Rejected proposal" : "Unselected proposal");
        return <li key={entry.id}>
          <strong>{entry.question}</strong><p>{entry.text}</p><span className="priority">{reviewed ||
            (entry.outcome === "conflict" ? "Needs conflict review" : entry.outcome === "open" ? "Still open" : entry.outcome === "review" ? "Needs evidence review" :
              entry.outcome === "pending_verification" ? "Verification pending" : "Resolved")}</span>
          {entry.outcome === "open" && entry.followUp && questions.some(({ id, status }) => id === entry.questionId && status === "open") &&
            <p><strong>Follow-up question</strong> {entry.followUp}</p>}
          {entry.outcome === "pending_verification" && <button className="text-link" type="button"
            disabled={busy || !result.projectId || !result.revisionId} onClick={() => onVerify(entry.id)}>Retry verification</button>}
        </li>;
      })}</ol>
    </div>}
    <div className="rows">{questions.length ? questions.map((question) => {
      const related = result.requirements.find(({ id }) => id === question.requirementId);
      const thresholdExample = /^At what stock level should an alert trigger\?$/i.test(question.text);
      const impact = dependencies?.impacts.find(({ id }) => {
        const node = dependencies.nodes.get(id);
        return node?.type === "decision" && node.requirementId === question.requirementId;
      });
      return <article className="decision question" key={question.id}>
        <div className="question-meta"><span className={`priority ${question.priority}`}>{question.priority} priority</span><span>{question.status === "open" ? "Open" : question.status === "verification_pending" ? "Verification pending" : "Resolved"}</span></div>
        <h3>{question.text}</h3>
        {impact && <p>Dependency impact · {impact.total} {impact.total === 1 ? "activity" : "activities"} affected</p>}
        {related?.explanation && <p>{related.explanation}</p>}
        {related && <DecisionEvidence row={related} context={result} onEvidence={onEvidence} />}
        <div className="inline-actions"><button className="text-link" type="button" onClick={() => onCopy(question.text)} aria-label={`Copy question: ${question.text}`}><Copy size={14} /> Copy question</button>
          <button className="text-link" type="button" onClick={() => onDecision(question.requirementId)}>Related decision <ArrowUpRight size={14} /></button>
          {question.status === "open" && <button className="text-link" type="button" onClick={() => onSelect(answerKey === question.id ? null : question.id)} disabled={busy} aria-expanded={answerKey === question.id}>{answerKey === question.id ? "Close answer" : "Add client answer"}</button>}</div>
        {answerKey === question.id && <form className="answer-form" onSubmit={(event) => { event.preventDefault(); onSubmit(question.id); }}>
          <label htmlFor="client-answer">Client answer</label>
          <p id="client-answer-hint">Enter the client’s answer in their own words. Short answers are fine.{thresholdExample && " For example, ‘Below 5 units’."}</p>
          <textarea id="client-answer" aria-describedby="client-answer-hint" value={answers[question.id] ?? ""} rows={3} maxLength={MAX_ANSWER} disabled={busy}
            onChange={(event) => onAnswer(question.id, event.target.value)} placeholder="Paste the client’s exact answer" />
          <button type="submit" className="button button-primary button-small" disabled={busy || !answers[question.id]?.trim()}>Update brief <ArrowUpRight size={15} /></button>
        </form>}
      </article>;
    }) : <p className="empty-line">No client questions match this view.</p>}</div>
  </>;
}
