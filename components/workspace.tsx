"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, Clipboard, Copy, Download, FileText, ListChecks, LoaderCircle, MessageSquareText, Printer, RotateCcw, ScanText, ShieldCheck, Sparkles, TriangleAlert, X } from "lucide-react";
import { downloadBrief, submitAnalysis } from "../lib/client";
import { MAX_REQUEST, type AnalysisResult, type Evidence } from "../lib/models";
import { samples } from "../lib/samples";
import { Checklist, Questions, Readiness, Requirements, Risks, SectionHead } from "./results";
import { SourcePane } from "./source-pane";

const views = [
  { id: "requirements", label: "Requirements", icon: ScanText },
  { id: "risks", label: "Scope risks", icon: TriangleAlert },
  { id: "checklist", label: "Checklist", icon: ListChecks },
  { id: "questions", label: "Questions", icon: MessageSquareText },
  { id: "brief", label: "Edit brief", icon: FileText },
] as const;

type View = typeof views[number]["id"];
type Operation = { type: "analyse"; request: string } | { type: "clarify"; questionId: string; answer: string };

function questionMessage(questions: string[]) {
  return ["Hi,", "", "Could you clarify the following so we can agree on the project scope?", "",
    ...questions.map((text, index) => `${index + 1}. ${text}`), "", "Thanks!"].join("\n");
}

export function Workspace() {
  const [request, setRequest] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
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
  const brief = editing ?? result?.brief.markdown ?? "";

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (failure) feedback.current?.focus();
  }, [failure]);
  useEffect(() => {
    if (!jump) return;
    const highlighted = [...document.querySelectorAll<HTMLElement>("#source-pane mark")].find((mark) =>
      Number(mark.dataset.sourceStart) <= jump.start && Number(mark.dataset.sourceEnd) >= jump.end);
    document.querySelector<HTMLElement>("#source-pane")?.focus({ preventScroll: true });
    highlighted?.scrollIntoView({ block: "nearest" });
  }, [jump]);
  useEffect(() => {
    if (decisionJump && view === "requirements") document.getElementById(decisionJump)?.scrollIntoView({ block: "center" });
  }, [decisionJump, view]);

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
    if (operation.type === "analyse" && result && editing !== null && !window.confirm("Start a new brief and replace your manual edits?")) return;
    const abort = new AbortController();
    controller.current = abort;
    setFailure(null);
    setNotice("");
    setPending(operation.type);
    try {
      const next = operation.type === "analyse"
        ? await submitAnalysis("analyse", { request: operation.request }, abort.signal)
        : await submitAnalysis("clarify", { state: result?.state, questionId: operation.questionId, answer: operation.answer }, abort.signal);
      if (abort.signal.aborted) return;
      setResult(next);
      if (operation.type === "analyse") {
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
      } else {
        setDone((current) => current.filter((id) => {
          const before = result?.deliverables.find((item) => item.id === id);
          const after = next.deliverables.find((item) => item.id === id);
          return before && after && before.description === after.description;
        }));
        setAnswers((current) => ({ ...current, [operation.questionId]: "" }));
        setAnswerKey(null);
        const outcome = next.clarifications.at(-1)?.outcome;
        setNotice(outcome === "conflict" ? "Answer recorded. Review the potential contradiction under Requirements." :
          outcome === "open" ? "Answer recorded. This decision still needs clarification." : "Answer recorded and analysis updated.");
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

  function adoptDraft() {
    if (editing === null || window.confirm("Replace your edits with the latest generated draft?")) {
      setEditing(null);
      setDraftAtEdit(null);
      setNotice("Generated draft restored.");
    }
  }

  return <main className="shell workspace" id="main">
    <div className="workspace-heading">
      <div className="intro-label"><span /> PROJECT INTAKE</div>
      <h1>Brief workspace</h1>
      <p>Paste a client request to see what’s agreed, what needs a question, and what belongs in the brief.</p>
    </div>
    <form className="panel input-panel" onSubmit={(event) => { event.preventDefault(); void run({ type: "analyse", request }); }} noValidate>
      <div className="panel-head"><div className="panel-icon"><Clipboard size={20} /></div><div><h2><label htmlFor="request">Client request</label></h2><p id="request-hint">Use the client’s original message, email or project notes.</p></div></div>
      <textarea id="request" ref={requestField} value={request} maxLength={MAX_REQUEST} disabled={!!pending}
        rows={6} onChange={(event) => { setRequest(event.target.value); setFailure(null); }} aria-describedby="request-hint request-count"
        placeholder="Paste your client’s project request here…" />
      <div className="input-tools"><div className="inline-actions">
        <button className="text-link" type="button" disabled={!!pending} onClick={() => void paste()}><Clipboard size={15} /> Paste</button>
        <button className="text-link" type="button" disabled={!!pending || !request} onClick={() => { setRequest(""); setFailure(null); requestField.current?.focus(); }}><X size={16} /> Clear</button>
      </div><span id="request-count">{request.length.toLocaleString("en")} / {MAX_REQUEST.toLocaleString("en")} characters</span></div>
      <div className="sample-list"><span>Sample requests</span>{samples.map((sample) => <button type="button" className="sample" key={sample.name} disabled={!!pending}
        onClick={() => { setRequest(sample.request); setFailure(null); requestField.current?.focus(); }}>{sample.name}</button>)}</div>
      <div className="input-footer"><p><ShieldCheck size={17} /> Sent to an external AI provider. Remove confidential details you don’t need.</p>
        <button className="button button-primary" type="submit" disabled={!!pending}>{pending === "analyse" ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={17} />} {pending === "analyse" ? "Analysing…" : "Analyse Request"} <ArrowRight size={17} /></button>
      </div>
    </form>
    {(pending || failure || notice) && <div className="workspace-feedback" ref={feedback} tabIndex={-1}>
      {pending && <div className="feedback" role="status"><LoaderCircle size={18} className="spin" /><span>{pending === "analyse" ? "Reviewing scope and source evidence…" : "Applying the client answer…"}</span>
        <button className="text-link" type="button" onClick={() => controller.current?.abort()}>Cancel</button></div>}
      {failure && <div className="feedback error" role="alert"><TriangleAlert size={18} /><span>{failure.text}</span>{failure.operation && <button className="text-link" type="button" onClick={() => void run(failure.operation!)}>Retry</button>}</div>}
      {notice && <div className="feedback success" role="status"><span>{notice}</span></div>}
    </div>}
    {result && <div className="result-area" ref={resultsHeading} tabIndex={-1}>
      <Readiness result={result} />
      <div className="result-layout">
        <div className="panel result-panel">
          <nav className="result-nav" aria-label="Analysis views">
            {views.map(({ id, label, icon: Icon }) => <button type="button" aria-pressed={view === id} key={id} onClick={() => { setView(id); setDecisionJump(null); }}><Icon size={16} />{label}</button>)}
          </nav>
          <div className="result-content">
            {view === "requirements" && <Requirements result={result} onEvidence={showEvidence} />}
            {view === "risks" && <Risks result={result} onDecision={(id) => { setView("requirements"); setDecisionJump(id); }} />}
            {view === "checklist" && <Checklist result={result} done={done} onEvidence={showEvidence}
              onToggle={(id) => setDone((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])}
              onCopy={() => void copy(result.deliverables.map(({ id, description }) => `- [${done.includes(id) ? "x" : " "}] ${description}`).join("\n"), "Checklist")} />}
            {view === "questions" && <Questions result={result} answerKey={answerKey} answers={answers} onSelect={setAnswerKey}
              onAnswer={(id, value) => setAnswers((current) => ({ ...current, [id]: value }))} busy={!!pending}
              onSubmit={(questionId) => void run({ type: "clarify", questionId, answer: answers[questionId] })}
              onCopy={(text) => void copy(questionMessage(text ? [text] : result.questions.filter(({ status }) => status === "open").map((question) => question.text)), "Client message")} />}
            {view === "brief" && <>
              <SectionHead title="Editable project brief" description="Review the generated draft and make it your own."
                actions={<button type="button" className="button button-outline button-small" onClick={() => void copy(brief, "Brief")}><Copy size={15} /> Copy brief</button>} />
              <div className="editor-status"><span>{editing === null ? "Generated draft" : "Your edited draft"}</span>
                {editing !== null && <button type="button" className="text-link" onClick={adoptDraft}><RotateCcw size={14} /> Reset to generated draft</button>}</div>
              {editing !== null && draftAtEdit !== result.brief.markdown && <details className="generated-preview"><summary>Updated draft available · compare changes</summary><pre>{result.brief.markdown}</pre></details>}
              <label className="sr-only" htmlFor="brief-editor">Brief Markdown</label>
              <textarea id="brief-editor" className="brief-editor" value={brief} onChange={(event) => { if (editing === null) setDraftAtEdit(result.brief.markdown); setEditing(event.target.value); }} rows={20} spellCheck={false} />
              <div className="export-actions">
                <button type="button" className="button button-outline button-small" onClick={() => downloadBrief(brief)}><Download size={16} /> Download Markdown</button>
                <button type="button" className="button button-outline button-small" onClick={() => window.print()}><Printer size={16} /> Print / save PDF</button>
              </div>
            </>}
          </div>
        </div>
        <SourcePane sources={result.sources} sourceId={sourceId} evidence={evidence} onSource={setSourceId} />
      </div>
      <article className="print-brief"><pre>{brief}</pre></article>
    </div>}
    {!result && !pending && <div className="empty-workspace"><ArrowDown size={16} /><span>Your analysis will appear here.</span></div>}
  </main>;
}
