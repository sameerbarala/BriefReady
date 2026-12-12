"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, Clipboard, Copy, Download, FileText, GitFork, ListChecks, LoaderCircle, MessageSquareText, Printer, RotateCcw, ScanText, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { Conflicts, type Choice } from "./conflicts";
import { History } from "./history";
import { MAX_REVISIONS, STORAGE_KEY, exportHistory, recordRevision, restoreProject, saveProject, type ProjectHistory } from "../lib/history";
import { downloadBrief, submitAnalysis } from "../lib/client";
import { MAX_REQUEST, type AnalysisResult, type Evidence } from "../lib/models";
import { samples } from "../lib/samples";
import { Checklist, Questions, Readiness, Requirements, Risks, SectionHead, SemanticAudit } from "./results";
import { Dependencies } from "./dependencies";
import { SourcePane } from "./source-pane";

const views = [
  { id: "requirements", label: "Requirements", icon: ScanText },
  { id: "risks", label: "Scope risks", icon: TriangleAlert },
  { id: "checklist", label: "Checklist", icon: ListChecks },
  { id: "questions", label: "Questions", icon: MessageSquareText },
  { id: "audit", label: "Evidence audit", icon: ShieldCheck },
  { id: "dependencies", label: "Dependencies", icon: GitFork },
  { id: "brief", label: "Edit brief", icon: FileText },
  { id: "conflicts", label: "Conflicts", icon: TriangleAlert },
  { id: "history", label: "History", icon: GitFork },
] as const;

type View = typeof views[number]["id"];
type Operation = { type: "analyse"; request: string } | { type: "clarify"; questionId: string; answer: string }
  | { type: "resolve"; choice: Choice; projectId: string; revisionId: string };

function questionMessage(questions: string[]) {
  return ["Hi,", "", "Could you clarify the following so we can agree on the project scope?", "",
    ...questions.map((text, index) => `${index + 1}. ${text}`), "", "Thanks!"].join("\n");
}

function BriefDocument({ markdown }: { markdown: string }) {
  return <article className="brief-document" aria-label="Project brief">{markdown.split("\n").map((line, index) => {
    const item = line.replace(/\\([\\<>&`*_\[\]])/g, "$1");
    if (item.startsWith("# ")) return <h2 key={index}>{item.slice(2)}</h2>;
    if (item.startsWith("## ")) return <h3 key={index}>{item.slice(3)}</h3>;
    return item.trim() ? <p key={index}>{item.replace(/^- /, "• ")}</p> : null;
  })}</article>;
}

export function Workspace({ provider }: { provider: string | null }) {
  const [history, setHistory] = useState<ProjectHistory | null>(null);
  const [remember, setRemember] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [storageWarning, setStorageWarning] = useState("");
  const [request, setRequest] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [view, setView] = useState<View>("requirements");
  const [editing, setEditing] = useState<string | null>(null);
  const [draftAtEdit, setDraftAtEdit] = useState<string | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [answerKey, setAnswerKey] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState("request");
  const [jump, setJump] = useState<Evidence | null>(null);
  const [decisionJump, setDecisionJump] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [pending, setPending] = useState<Operation["type"] | null>(null);
  const [failure, setFailure] = useState<{ text: string; operation?: Operation } | null>(null);
  const [notice, setNotice] = useState("");
  const controller = useRef<AbortController | null>(null);
  const requestField = useRef<HTMLTextAreaElement>(null);
  const resultsHeading = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const showIntake = !result || intakeOpen;
  const brief = editing ?? result?.brief.markdown ?? "";

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = restoreProject(window.sessionStorage);
        if (saved) {
          setResult(saved.result);
          setRequest(saved.result.sources[0].text);
          setHistory(saved.history);
          setEditing(saved.draft);
          setDraftAtEdit(saved.draftAtEdit);
          setDone(saved.done);
          setRemember(true);
        }
      } catch {
        setStorageWarning("The saved project could not be opened. Use Clear saved project to remove it.");
      } finally {
        setHydrated(true);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!remember || !history || !result) return;
    const frame = window.requestAnimationFrame(() => {
      try {
        saveProject(window.sessionStorage, history, result, editing, draftAtEdit, done);
        setStorageWarning("");
      } catch {
        setStorageWarning("The latest changes could not be saved in this tab. Keep this tab open and export your brief.");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [remember, history, result, editing, draftAtEdit, done]);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (failure) feedback.current?.focus();
  }, [failure]);
  useEffect(() => {
    if (!jump) return;
    const highlighted = [...document.querySelectorAll<HTMLElement>("#source-pane mark")].find((mark) =>
      Number(mark.dataset.sourceStart) <= jump.start && Number(mark.dataset.sourceEnd) >= jump.end);
    document.querySelector<HTMLElement>("#source-pane")?.focus({ preventScroll: true });
    if (highlighted) highlighted.scrollIntoView({ block: "nearest" });
    else document.getElementById("source-pane")?.scrollIntoView({ block: "nearest" });
  }, [jump]);
  useEffect(() => {
    if (decisionJump && view === "requirements") {
      const decision = document.getElementById(decisionJump);
      decision?.focus({ preventScroll: true });
      decision?.scrollIntoView({ block: "nearest" });
    }
  }, [decisionJump, view]);

  function selectView(id: View) {
    setView(id);
    setDecisionJump(null);
  }

  function reviewDecision(id: string) {
    setView("requirements");
    setDecisionJump(id);
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const offset = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const next = event.key === "Home" ? 0 : event.key === "End" ? views.length - 1 :
      offset ? (index + offset + views.length) % views.length : null;
    if (next === null) return;
    event.preventDefault();
    const id = views[next].id;
    selectView(id);
    document.getElementById(`tab-${id}`)?.focus();
  }

  function openDependencyQuestion(id: string) {
    selectView("questions");
    setAnswerKey(id);
    window.requestAnimationFrame(() => {
      const field = document.getElementById("client-answer");
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "center" });
    });
  }

  function showEvidence(spans: Evidence[], selected = spans[0]) {
    setEvidence(spans);
    setSourceId(selected.sourceId);
    setJump({ ...selected });
  }

  async function copy(text: string, label: string) {
    setNotice("");
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`${label} copied.`);
    } catch {
      setFailure({ text: "Clipboard access was denied. Select and copy the text manually." });
    }
  }

  async function paste() {
    setFailure(null);
    try {
      const content = await navigator.clipboard.readText();
      if (content.length > MAX_REQUEST) {
        setFailure({ text: `The clipboard text exceeds ${MAX_REQUEST.toLocaleString("en")} characters. Shorten it and paste again.` });
        return;
      }
      setRequest(content);
      requestField.current?.focus();
    } catch {
      setFailure({ text: "Clipboard access was denied. Use your device’s paste shortcut in the request field." });
    }
  }

  async function run(operation: Operation) {
    if (controller.current) return;
    if (operation.type === "analyse" && !operation.request.trim()) {
      setFailure({ text: "Enter a client request before starting analysis." });
      return;
    }
    const replacesWork = result && (remember || editing !== null || done.length || result.clarifications.length ||
      (history?.revisions.length ?? 0) > 1 || (operation.type === "analyse" && operation.request !== result.sources[0]?.text));
    if (operation.type === "analyse" && replacesWork && !window.confirm("Start a new project and replace this project's history and working brief?")) return;
    if (operation.type === "resolve" && operation.revisionId !== result?.revisionId) return;
    if (operation.type !== "analyse" && (history?.revisions.length ?? 0) >= MAX_REVISIONS) {
      setFailure({ text: "This project reached its version limit. Export your work before starting a new project." });
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setFailure(null);
    setNotice("");
    setPending(operation.type);
    try {
      const next = operation.type === "analyse"
        ? await submitAnalysis("analyse", { request: operation.request }, abort.signal)
        : await submitAnalysis("clarify", operation.type === "resolve" ? {
          state: result?.state, ...operation.choice, projectId: operation.projectId, revisionId: operation.revisionId,
        } : { state: result?.state, questionId: operation.questionId, answer: operation.answer,
          projectId: result?.projectId, revisionId: result?.projectId ? result.revisionId : undefined,
        }, abort.signal);
      if (abort.signal.aborted) return;
      if ("unchangedCommitment" in next) {
        setNotice("That matches the existing commitment. The project is unchanged.");
        return;
      }
      const continuing = operation.type !== "analyse";
      const completed = continuing ? done.filter((id) => {
        const before = result?.deliverables.find((item) => item.id === id);
        const after = next.deliverables.find((item) => item.id === id);
        return before && after && before.description === after.description;
      }) : [];
      const origin = operation.type === "resolve" ? operation.choice.action === "accept" ? "Conflict accepted" : "Conflict rejected"
        : continuing ? "Client clarification" : "Initial analysis";
      setHistory(recordRevision(continuing ? history : null, next, origin, continuing ? editing : null, completed));
      setResult(next);
      setDone(completed);
      if (operation.type === "analyse") {
        setIntakeOpen(false);
        setPreview(false);
        setEditing(null);
        setDraftAtEdit(null);
        setDone([]);
        setAnswers({});
        setAnswerKey(null);
        setView("requirements");
        setSourceId("request");
        setEvidence([]);
        setJump(null);
        setDecisionJump(null);
        window.requestAnimationFrame(() => {
          resultsHeading.current?.focus({ preventScroll: true });
          resultsHeading.current?.scrollIntoView({ block: "start" });
        });
      } else if (operation.type === "resolve") {
        setNotice(next.resolutions?.at(-1)?.reason ?? "Conflict decision recorded.");
      } else {
        setAnswers((current) => ({ ...current, [operation.questionId]: "" }));
        setAnswerKey(null);
        const outcome = next.clarifications.at(-1)?.outcome;
        const repeated = next.clarifications.length === result?.clarifications.length;
        if (outcome === "resolved") {
          const resolved = next.questions.find(({ id }) => id === operation.questionId);
          const spans = next.requirements.find(({ id }) => id === resolved?.requirementId)?.evidence ?? [];
          setEvidence(spans);
          const answerSource = next.clarifications.at(-1)?.id;
          setSourceId(spans.find(({ sourceId }) => sourceId === answerSource)?.sourceId ?? spans[0]?.sourceId ?? "request");
        }
        setNotice(repeated ? "That answer is already recorded. Add more detail to clarify this decision." : outcome === "conflict" ? "Answer recorded. Review the potential contradiction under Requirements." :
          outcome === "review" ? "Answer recorded. Review the updated claim in Evidence audit." :
          outcome === "open" ? "Answer recorded. This decision still needs clarification." :
            editing !== null ? "Decision resolved. Review the updated generated draft alongside your edits." :
              "Decision resolved. Readiness and the generated draft have been updated.");
        window.requestAnimationFrame(() => feedback.current?.scrollIntoView({ block: "nearest" }));
      }
    } catch (error) {
      const text = abort.signal.aborted ? "Analysis cancelled. Your text is still here."
        : error instanceof DOMException ? "The service timed out. Try again."
          : error instanceof TypeError ? "The service could not be reached. Check your connection and retry."
            : error instanceof Error ? error.message : "Analysis could not be completed.";
      setFailure({ text, operation });
    } finally {
      if (controller.current === abort) controller.current = null;
      setPending(null);
    }
  }

  function removeSavedProject() {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
      setRemember(false);
      setStorageWarning("");
      return true;
    } catch {
      setStorageWarning("Browser storage could not be cleared. Use your browser’s site data controls.");
      return false;
    }
  }

  function clearProject() {
    if (!window.confirm("Clear this project's saved history, working brief and checklist?") || !removeSavedProject()) return;
    setResult(null);
    setHistory(null);
    setRequest("");
    setEditing(null);
    setDraftAtEdit(null);
    setDone([]);
    setAnswers({});
    setAnswerKey(null);
    setPreview(false);
    setSourceId("request");
    setEvidence([]);
    setJump(null);
    setDecisionJump(null);
    setFailure(null);
    setNotice("");
    setView("requirements");
  }

  function adoptDraft() {
    if (editing === null || window.confirm("Replace your edits with the latest generated draft?")) {
      setEditing(null);
      setDraftAtEdit(null);
      setNotice("Generated draft restored.");
    }
  }

  return <main className="shell workspace" id="main">
    <div className={`workspace-heading${showIntake ? "" : " compact-heading"}`}>
      <div><h1>{showIntake ? "Analyse a client request" : "Brief workspace"}</h1>
        {showIntake && <p>Start with the original message. BriefReady will find the agreed scope and show you what to ask next.</p>}</div>
      {result && <button type="button" className="button button-outline" aria-expanded={showIntake} aria-controls="intake"
        disabled={!!pending} onClick={() => setIntakeOpen(!intakeOpen)}>{showIntake ? "Close request editor" : "Edit request"}</button>}
    </div>
    <div className="intake-layout" id="intake" hidden={!showIntake}>
      <form className="panel input-panel" onSubmit={(event) => { event.preventDefault(); void run({ type: "analyse", request }); }} noValidate>
        <div className="panel-head"><div className="panel-icon"><Clipboard size={20} /></div><div><h2><label htmlFor="request">Client request</label></h2><p id="request-hint">Paste an email, chat message or rough project notes.</p></div></div>
        <textarea id="request" ref={requestField} value={request} maxLength={MAX_REQUEST} disabled={!!pending}
          rows={9} onChange={(event) => { setRequest(event.target.value); setFailure(null); }} aria-describedby="request-hint request-count"
          placeholder="We need a website with…" />
        <div className="input-tools"><div className="inline-actions">
          <button className="text-link" type="button" disabled={!!pending} onClick={() => void paste()}><Clipboard size={15} /> Paste</button>
          <button className="text-link" type="button" disabled={!!pending || !request} onClick={() => { setRequest(""); setFailure(null); requestField.current?.focus(); }}><X size={16} /> Clear</button>
        </div><span id="request-count">{request.length.toLocaleString("en")} / {MAX_REQUEST.toLocaleString("en")} characters</span></div>
        <div className="input-footer">
          <button className="button button-primary" type="submit" disabled={!!pending || !hydrated}>{pending === "analyse" ? <LoaderCircle className="spin" size={17} /> : <ScanText size={17} />} {pending === "analyse" ? "Analysing…" : "Analyse Request"} <ArrowRight size={17} /></button>
        </div>
      </form>
      <aside className="panel intake-aside" aria-labelledby="sample-title">
        <h2 id="sample-title">Try a sample</h2>
        <p>Load a sample into the editor and change any detail before running analysis.</p>
        <div className="sample-list">{samples.map((sample) => <button type="button" className="sample" key={sample.name} disabled={!!pending}
          onClick={() => { setRequest(sample.request); setFailure(null); requestField.current?.focus(); }}>{sample.name}<ArrowRight size={15} /></button>)}</div>
        <p className="intake-privacy"><ShieldCheck size={17} /><span>{provider ? `Extraction and semantic verification may send requests and answers to ${provider}.` : "Live analysis requires a configured AI provider."} Remove confidential details you don’t need.</span></p>
      </aside>
    </div>
    {(result || storageWarning) && <div className="project-controls">
      {result && <label><input type="checkbox" checked={remember} onChange={(event) => {
        if (event.target.checked) setRemember(true);
        else removeSavedProject();
      }} /> Save this project in this tab</label>}
      {history && result && <button className="text-link" type="button"
        onClick={() => exportHistory(history, result, editing, done)}>Export project history</button>}
      <button className="text-link" type="button" onClick={clearProject} disabled={!!pending}>Clear saved project</button>
      {result && <small>Opt in to recover the brief, sources, answers and checklist after refresh. Data stays in this browser tab and is usually removed when it closes. Clear it before leaving a shared device.</small>}
      {storageWarning && <p role="alert">{storageWarning}</p>}
      {result?.expiresAt && result.expiresAt <= Date.now() &&
        <p role="alert">The signed clarification session expired. Your history and exports remain available. To continue, export your work, then analyse the original request as a new project.</p>}
    </div>}
    {(pending || failure || notice) && <div className="workspace-feedback" ref={feedback} tabIndex={-1}>
      {pending && <div className="feedback" role="status"><LoaderCircle size={18} className="spin" /><span><strong>{pending === "analyse" ? "Analysing the request" : pending === "resolve" ? "Recording your decision" : "Applying the client answer"}</strong>
        <small>{pending === "analyse" ? "Analysis extracts requirements, checks source quotes, verifies their meaning and prepares a working brief." :
          "The answer and its supporting evidence are checked before the analysis updates."}</small></span>
        <button className="text-link" type="button" onClick={() => controller.current?.abort()}>Cancel</button></div>}
      {failure && <div className="feedback error" role="alert"><TriangleAlert size={18} /><span>{failure.text}</span>{failure.operation && <button className="text-link" type="button" onClick={() => void run(failure.operation!)}>Retry</button>}</div>}
      {notice && <div className="feedback success" role="status"><span>{notice}</span></div>}
    </div>}
    {result && <div className="result-area" ref={resultsHeading} tabIndex={-1}>
      <Readiness result={result} onSource={() => {
        const pane = document.getElementById("source-pane");
        pane?.focus({ preventScroll: true });
        pane?.scrollIntoView({ block: "nearest" });
      }} />
      <div className="result-layout">
        <div className="panel result-panel">
          <div className="result-nav" role="tablist" aria-label="Analysis views">
            {views.map(({ id, label, icon: Icon }, index) => <button type="button" role="tab" id={`tab-${id}`}
              aria-selected={view === id} aria-controls="analysis-view" tabIndex={view === id ? 0 : -1}
              key={id} onClick={() => selectView(id)} onKeyDown={(event) => navigateTabs(event, index)}>
              <Icon size={16} aria-hidden="true" />{label}
            </button>)}
          </div>
          <div className="result-content" id="analysis-view" role="tabpanel" tabIndex={0} aria-labelledby={`tab-${view}`}>
            {view === "requirements" && <Requirements result={result} onEvidence={showEvidence} decisionJump={decisionJump} />}
            {view === "audit" && <SemanticAudit result={result} onEvidence={showEvidence} onDecision={reviewDecision} />}
            {view === "risks" && <Risks result={result} onDecision={reviewDecision} />}
            {view === "checklist" && <Checklist result={result} done={done} onEvidence={showEvidence}
              onToggle={(id) => !pending && setDone((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])}
              onCopy={() => void copy(result.deliverables.map(({ id, description }) => `- [${done.includes(id) ? "x" : " "}] ${description}`).join("\n"), "Checklist")} />}
            {view === "questions" && <Questions result={result} answerKey={answerKey} answers={answers} onSelect={setAnswerKey}
              onDecision={reviewDecision} onEvidence={showEvidence}
              onAnswer={(id, value) => setAnswers((current) => ({ ...current, [id]: value }))} busy={!!pending}
              onSubmit={(questionId) => void run({ type: "clarify", questionId, answer: answers[questionId] })}
              onCopy={(text) => void copy(text ?? questionMessage(result.questions.filter(({ status }) => status === "open").map((question) => question.text)), text ? "Question" : "Client message")} />}
            {view === "dependencies" && <Dependencies result={result} onDecision={reviewDecision}
              onQuestion={openDependencyQuestion} onEvidence={showEvidence} />}
            {view === "history" && history && <History key={history.projectId} history={history} onEvidence={showEvidence} />}
            {view === "conflicts" && <Conflicts key={history?.projectId} result={result} busy={!!pending}
              onEvidence={showEvidence} onAnswer={(id, answer) => void run({ type: "clarify", questionId: `revision-${id}`, answer })}
              onChoose={(choice) => {
                if (result.projectId && result.revisionId) void run({
                  type: "resolve", choice, projectId: result.projectId, revisionId: result.revisionId,
                });
              }} />}
            {view === "brief" && <>
              <SectionHead title="Editable project brief" description="Review the generated draft and make it your own."
                actions={<button type="button" className="button button-outline button-small" onClick={() => void copy(brief, "Brief")}><Copy size={15} /> Copy brief</button>} />
              <div className="editor-status"><span>{editing === null ? "Generated draft" : "Your edited draft · Manual changes require review"}</span>
                {editing !== null && <button type="button" className="text-link" disabled={!!pending} onClick={adoptDraft}><RotateCcw size={14} /> Reset to generated draft</button>}</div>
              {editing !== null && draftAtEdit !== result.brief.markdown && <details className="generated-preview"><summary>Updated draft available · compare changes</summary><pre>{result.brief.markdown}</pre></details>}
              <div className="brief-mode" role="group" aria-label="Brief view">
                <button type="button" className="filter-button" aria-pressed={!preview} onClick={() => setPreview(false)}>Edit Markdown</button>
                <button type="button" className="filter-button" aria-pressed={preview} onClick={() => setPreview(true)}>Document preview</button>
              </div>
              {preview ? <BriefDocument markdown={brief} /> : <>
                <label className="sr-only" htmlFor="brief-editor">Brief Markdown</label>
                <textarea id="brief-editor" className="brief-editor" disabled={!!pending} maxLength={250_000} value={brief} onChange={(event) => { if (editing === null) setDraftAtEdit(result.brief.markdown); setEditing(event.target.value); }} rows={20} spellCheck={false} />
              </>}
              <div className="export-actions">
                <button type="button" className="button button-outline button-small" onClick={() => downloadBrief(brief)}><Download size={16} /> Download Markdown</button>
                <button type="button" className="button button-outline button-small" onClick={() => window.print()}><Printer size={16} /> Print / save PDF</button>
              </div>
            </>}
          </div>
        </div>
        <SourcePane sources={result.sources} sourceId={sourceId} evidence={evidence} onSource={setSourceId} />
      </div>
      <div className="print-brief"><BriefDocument markdown={brief} /></div>
    </div>}
  </main>;
}
