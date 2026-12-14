"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, Clipboard, Copy, Download, FileText, GitFork, History as HistoryIcon, LayoutDashboard, ListChecks, LoaderCircle, MessageSquareText, PanelRight, Printer, RotateCcw, ScanText, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { Conflicts, type Choice } from "./conflicts";
import { History } from "./history";
import { MAX_REVISIONS, STORAGE_KEY, exportHistory, recordRevision, restoreProject, saveProject, type ProjectHistory } from "../lib/history";
import { AnalysisRequestError, downloadBrief, formatCooldown, submitAnalysis } from "../lib/client";
import { awaitingSourceVerification, MAX_REQUEST, type AnalysisResult, type Evidence } from "../lib/models";
import { samples } from "../lib/samples";
import { Checklist, Questions, Requirements, Risks, SectionHead, SemanticAudit } from "./results";
import { deliverableLabel } from "../lib/decisions";
import { Dependencies } from "./dependencies";
import { SourcePane } from "./source-pane";
import { Overview } from "./overview";

const navigation = [
  { title: "Workspace", views: [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "requirements", label: "Requirements", icon: ScanText },
    { id: "risks", label: "Scope risks", icon: TriangleAlert },
    { id: "checklist", label: "Checklist", icon: ListChecks },
    { id: "questions", label: "Questions", icon: MessageSquareText },
  ] },
  { title: "Analysis", views: [
    { id: "audit", label: "Evidence audit", icon: ShieldCheck },
    { id: "dependencies", label: "Dependencies", icon: GitFork },
    { id: "conflicts", label: "Conflicts", icon: TriangleAlert },
  ] },
  { title: "Project brief", views: [
    { id: "brief", label: "Edit brief", icon: FileText },
    { id: "history", label: "History", icon: HistoryIcon },
  ] },
] as const;

type View = typeof navigation[number]["views"][number]["id"];
const viewOrder: View[] = navigation.flatMap(({ views }) => views.map(({ id }) => id));
type Operation = { type: "analyse"; request: string } | { type: "clarify"; questionId: string; answer: string }
  | { type: "verify"; answerId: string }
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

export function Workspace({ provider, startWithSample }: { provider: string | null; startWithSample: boolean }) {
  const [history, setHistory] = useState<ProjectHistory | null>(null);
  const [remember, setRemember] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [storageWarning, setStorageWarning] = useState("");
  const [request, setRequest] = useState<string>(startWithSample ? samples[0].request : "");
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
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [evidenceRole, setEvidenceRole] = useState<string>();
  const [evidenceDecision, setEvidenceDecision] = useState<string>();
  const [noticeWarning, setNoticeWarning] = useState(false);
  const evidenceOrigin = useRef<HTMLElement | null>(null);
  const [fallbackAttempted, setFallbackAttempted] = useState(false);
  const [pending, setPending] = useState<Operation["type"] | null>(null);
  const [failure, setFailure] = useState<{ text: string; operation?: Operation } | null>(null);
  const cooldownUntil = useRef(0);
  const [cooldown, setCooldown] = useState(0);
  function startCooldown(seconds: number) {
    if (seconds <= 0) return;
    cooldownUntil.current = Math.max(cooldownUntil.current, Date.now() + seconds * 1000);
    setCooldown(Math.ceil((cooldownUntil.current - Date.now()) / 1000));
  }
  const cooling = cooldown > 0;
  useEffect(() => {
    if (!cooling) return;
    const timer = window.setInterval(() => {
      setCooldown(Math.max(0, Math.ceil((cooldownUntil.current - Date.now()) / 1000)));
    }, 250);
    return () => window.clearInterval(timer);
  }, [cooling]);
  const [notice, setNotice] = useState("");
  const controller = useRef<AbortController | null>(null);
  const latestResult = useRef<AnalysisResult | null>(null);
  const recoveryEnabled = useRef(false);
  const restored = useRef(false);
  const requestField = useRef<HTMLTextAreaElement>(null);
  const resultsHeading = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const showIntake = !result || intakeOpen;
  const brief = editing ?? result?.brief.markdown ?? "";
  const projectTitle = result?.title === "Project brief" && result.summary ? result.summary : result?.title;
  const lastVersion = history?.revisions.at(-1)?.number ?? 1;
  const openQuestions = result?.questions.filter(({ status }) => status === "open").length ?? 0;
  const navCounts: Partial<Record<View, number>> = {
    questions: openQuestions, conflicts: result?.conflicts.length, history: lastVersion,
  };

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        if (restored.current) {
          if (startWithSample) { setRequest(samples[0].request); setIntakeOpen(true); }
          return;
        }
        restored.current = true;
        const saved = restoreProject(window.sessionStorage);
        if (saved) {
          latestResult.current = saved.result;
          setResult(saved.result);
          if (startWithSample) {
            setRequest(samples[0].request);
            setIntakeOpen(true);
          } else {
            setRequest(saved.result.sources[0].text);
          }
          setHistory(saved.history);
          setEditing(saved.draft);
          setDraftAtEdit(saved.draftAtEdit);
          setDone(saved.done);
          recoveryEnabled.current = true;
          setRemember(true);
        }
      } catch {
        setStorageWarning("The saved project could not be opened. Use Clear saved project to remove it.");
      } finally {
        setHydrated(true);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [startWithSample]);

  useEffect(() => {
    if (!remember || !history || !result) return;
    const frame = window.requestAnimationFrame(() => {
      if (!recoveryEnabled.current || latestResult.current !== result) return;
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
    const pane = document.getElementById("source-pane");
    pane?.focus({ preventScroll: true });
    (highlighted ?? pane)?.scrollIntoView({ block: "nearest", behavior: "instant" });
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

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, id: View) {
    const index = viewOrder.indexOf(id);
    const offset = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 :
      ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
    const next = event.key === "Home" ? 0 : event.key === "End" ? viewOrder.length - 1 :
      offset ? (index + offset + viewOrder.length) % viewOrder.length : null;
    if (next === null) return;
    event.preventDefault();
    selectView(viewOrder[next]);
    document.getElementById(`tab-${viewOrder[next]}`)?.focus();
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

  function openInspector(focus = true) {
    evidenceOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setInspectorOpen(true);
    if (focus) window.requestAnimationFrame(() => document.getElementById("source-pane")?.focus());
  }

  function closeInspector() {
    setInspectorOpen(false);
    const origin = evidenceOrigin.current;
    if (origin?.isConnected) origin.focus();
    else document.getElementById("inspector-toggle")?.focus();
  }

  function showEvidence(spans: Evidence[], selected = spans[0], role?: string, decisionId?: string) {
    if (!selected) return;
    openInspector(false);
    setEvidence(spans);
    setSourceId(selected.sourceId);
    setEvidenceRole(role);
    setEvidenceDecision(decisionId);
    setJump({ ...selected });
  }

  function exportFile(action: () => void) {
    try {
      action();
    } catch {
      setFailure({ text: "The export could not be started. Your project is still open. Try again or copy the brief." });
    }
  }

  async function copy(text: string, label: string) {
    setNotice("");
    setNoticeWarning(false);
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
    if (controller.current || latestResult.current !== result || (operation.type !== "resolve" && cooldownUntil.current > Date.now())) return;
    if (operation.type === "analyse" && operation.request.length > MAX_REQUEST) {
      setFailure({ text: `Shorten the request to ${MAX_REQUEST.toLocaleString("en")} characters before analysing.` });
      return;
    }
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
    setNoticeWarning(false);
    setPending(operation.type);
    setFallbackAttempted(false);
    try {
      const next = operation.type === "analyse"
        ? await submitAnalysis("analyse", { request: operation.request }, abort.signal, startCooldown, () => setFallbackAttempted(true))
        : await submitAnalysis("clarify", operation.type === "resolve" ? {
          state: result?.state, ...operation.choice, projectId: operation.projectId, revisionId: operation.revisionId,
        } : operation.type === "verify" ? { action: "verify", state: result?.state, answerId: operation.answerId,
          projectId: result?.projectId, revisionId: result?.revisionId,
        } : { state: result?.state, questionId: operation.questionId, answer: operation.answer,
          projectId: result?.projectId, revisionId: result?.projectId ? result.revisionId : undefined,
        }, abort.signal, operation.type === "resolve" ? undefined : startCooldown, () => setFallbackAttempted(true));
      if (abort.signal.aborted || controller.current !== abort || latestResult.current !== result) return;
      if ("unchangedCommitment" in next) {
        setNoticeWarning(true);
        setNotice("That matches the existing commitment. The project is unchanged.");
        return;
      }
      const continuing = operation.type !== "analyse";
      if (continuing && result?.projectId && next.projectId && (result.projectId !== next.projectId ||
          result.sources.some(({ id, text }, index) => next.sources[index]?.id !== id || next.sources[index].text !== text))) {
        throw new AnalysisRequestError("A response for an older project revision was ignored. Your current work is still open.", true);
      }
      const completed = continuing ? done.filter((id) => {
        const before = result?.deliverables.find((item) => item.id === id);
        const after = next.deliverables.find((item) => item.id === id);
        return before && after && before.description === after.description;
      }) : [];
      const origin = operation.type === "resolve" ? operation.choice.action === "accept" ? "Conflict accepted" : "Conflict rejected"
        : operation.type === "verify" ? operation.answerId === "request" ? "Request verification" : "Answer verification" : continuing ? "Client clarification" : "Initial analysis";
      const nextHistory = recordRevision(continuing ? history : null, next, origin, continuing ? editing : null, completed,
        operation.type === "verify" && operation.answerId !== "request" ? operation.answerId : undefined);
      latestResult.current = next;
      if (recoveryEnabled.current) {
        try {
          saveProject(window.sessionStorage, nextHistory, next, continuing ? editing : null, continuing ? draftAtEdit : null, completed);
          setStorageWarning("");
        } catch {
          setStorageWarning("The latest changes could not be saved in this tab. Keep this tab open and export your brief.");
        }
      }
      setHistory(nextHistory);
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
        setInspectorOpen(false);
        setDecisionJump(null);
        window.requestAnimationFrame(() => {
          resultsHeading.current?.focus({ preventScroll: true });
          resultsHeading.current?.scrollIntoView({ block: "start" });
        });
      } else if (operation.type === "resolve") {
        setNotice(next.resolutions?.at(-1)?.reason ?? "Conflict decision recorded.");
      } else if (operation.type === "verify") {
        const outcome = operation.answerId === "request"
          ? next.requirements.some((row) => awaitingSourceVerification(row, "request"))
            ? "pending_verification" : "resolved"
          : next.clarifications.find(({ id }) => id === operation.answerId)?.outcome;
        setNoticeWarning(outcome !== "resolved");
        setNotice(operation.answerId === "request"
          ? outcome === "resolved" ? "Request verification finished. Check Evidence audit for the results."
            : "Request verification is still pending. The extracted requirements are saved."
          : outcome === "resolved" ? "Verification complete. The recorded answer has been applied."
          : outcome === "review" ? "Review the recorded answer in Evidence audit."
            : "Verification is still pending. The recorded answer is saved.");
      } else {
        setAnswers((current) => ({ ...current, [operation.questionId]: "" }));
        setAnswerKey(null);
        const outcome = next.clarifications.at(-1)?.outcome;
        const repeated = next.clarifications.length === result?.clarifications.length;
        if (outcome === "resolved") {
          const resolved = next.questions.find(({ id }) => id === operation.questionId);
          const spans = next.requirements.find(({ id }) => id === resolved?.requirementId)?.evidence ?? [];
          setEvidence(spans);
          setInspectorOpen(true);
          setJump(null);
          setEvidenceDecision(undefined);
          setEvidenceRole(undefined);
          const answerSource = next.clarifications.at(-1)?.id;
          setSourceId(spans.find(({ sourceId }) => sourceId === answerSource)?.sourceId ?? spans[0]?.sourceId ?? "request");
        }
        setNoticeWarning(repeated || outcome !== "resolved");
        setNotice(repeated ? "That answer is already recorded." : outcome === "conflict" ? "Answer recorded. Review the proposed change in Conflicts." :
          outcome === "review" ? "Answer recorded. Review the updated claim in Evidence audit." :
          outcome === "pending_verification" ? "Answer recorded. Verification is pending. You can retry verification without resubmitting." :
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
      setFailure({ text, operation: error instanceof AnalysisRequestError && !error.retryable ? undefined : operation });
    } finally {
      if (controller.current === abort) controller.current = null;
      setPending(null);
    }
  }

  function enableRecovery() {
    if (!history || !result) return;
    try {
      saveProject(window.sessionStorage, history, result, editing, draftAtEdit, done);
      recoveryEnabled.current = true;
      setRemember(true);
      setStorageWarning("");
    } catch {
      setStorageWarning("This project could not be saved in this tab. Keep this tab open and export your brief.");
    }
  }

  function removeSavedProject() {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
      recoveryEnabled.current = false;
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
    latestResult.current = null;
    setResult(null);
    setFallbackAttempted(false);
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
    setInspectorOpen(false);
    setDecisionJump(null);
    setFailure(null);
    setNotice("");
    setView("requirements");
  }

  function adoptDraft() {
    if (editing === null || window.confirm("Replace your edits with the latest generated draft?")) {
      setEditing(null);
      setDraftAtEdit(null);
      setNoticeWarning(false);
      setNotice("Generated draft restored.");
    }
  }

  return <main className={`shell workspace${result ? " workspace-active" : ""}`} id="main">
    <header className={`workspace-heading${result ? " compact-heading" : ""}`}>
      <div className="workspace-title">
        <h1>{showIntake ? "Analyse a client request" : "Brief workspace"}</h1>
        {!result && <p>Paste a client message to identify requirements, verify evidence and prepare a project brief.</p>}
        {result && !showIntake && <p className="project-title">{projectTitle} · Version {lastVersion}</p>}
      </div>
      {result && <div className="workspace-actions">
        <button type="button" className="button button-outline button-small" aria-expanded={showIntake} aria-controls="intake"
          disabled={!!pending} onClick={() => setIntakeOpen(!intakeOpen)}>{showIntake ? "Close request editor" : "Edit request"}</button>
        <button type="button" id="inspector-toggle" className="button button-outline button-small" aria-expanded={inspectorOpen} aria-controls="source-pane"
          onClick={() => inspectorOpen ? closeInspector() : openInspector()}><PanelRight size={16} aria-hidden="true" /> Evidence</button>
        <button type="button" className="button button-primary button-small" onClick={() => exportFile(() => downloadBrief(brief))}>
          <Download size={16} aria-hidden="true" /> Export brief
        </button>
      </div>}
    </header>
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
          <button className="button button-primary" type="submit" disabled={!!pending || cooling || !hydrated}>{pending === "analyse" ? <LoaderCircle className="spin" size={17} /> : <ScanText size={17} />} {pending === "analyse" ? "Analysing…" : "Analyse Request"} <ArrowRight size={17} /></button>
        </div>
      </form>
      <aside className="panel intake-aside" aria-labelledby="sample-title">
        <h2 id="sample-title">Fictional sample requests</h2>
        <p>Choose an example, then edit or analyse it.</p>
        <div className="sample-list">{samples.map((sample) => <button type="button" className="sample" key={sample.name} disabled={!!pending}
          onClick={() => { setRequest(sample.request); setFailure(null); requestField.current?.focus(); }}>{sample.name}<ArrowRight size={15} /></button>)}</div>
        <p className="intake-privacy"><ShieldCheck size={17} /><span>{provider ? `BriefReady sends requests and answers to ${provider} for extraction and semantic verification.` : "Live analysis requires a configured AI provider."} Submit only non-sensitive business information. Remove confidential documents, personal data, credentials and trade secrets.{provider?.includes("Google Gemini") && " Unpaid Gemini can use submissions and responses for product improvement. This Gemini workspace is for eligible adults working in a professional capacity."}</span></p>
      </aside>
    </div>
    {(result || storageWarning) && <div className="project-controls">
      {result && <label><input type="checkbox" checked={remember} aria-describedby="recovery-help" onChange={(event) => {
        if (event.target.checked) enableRecovery();
        else removeSavedProject();
      }} /> Save this project in this tab</label>}
      {history && result && <button className="text-link" type="button"
        onClick={() => exportFile(() => exportHistory(history, result, editing, done))}>Export project history</button>}
      <button className="text-link" type="button" onClick={clearProject} disabled={!!pending}>Clear saved project</button>
      {result && <details className="recovery-help"><summary>{remember ? "Tab recovery on" : "Tab recovery off"}</summary>
        <p id="recovery-help">Opt in to recover the brief, sources, answers and checklist after refresh. Data stays in this browser tab and is usually removed when it closes. Clear it before leaving a shared device.</p>
      </details>}
      {storageWarning && <p role="alert">{storageWarning}</p>}
      {result?.expiresAt && result.expiresAt <= Date.now() &&
        <p role="alert">The signed clarification session expired. Your history and exports remain available. To continue, export your work, then analyse the original request as a new project.</p>}
    </div>}
    {result?.requirements.some(({ semanticAudit }) => semanticAudit?.availability === "unavailable") &&
      <div className="workspace-feedback"><div className="feedback warning" role="status">
        <span>{result.requirements.some((row) => awaitingSourceVerification(row, "request"))
          ? "Requirements were extracted and are saved in this workspace. Semantic verification is pending. Review the source or retry verification."
          : "Some claims could not be verified. Review their sources in Evidence audit before using the brief."}</span>
        {result.requirements.some((row) => awaitingSourceVerification(row, "request")) &&
          <button className="text-link" type="button" disabled={!!pending || cooling}
            onClick={() => void run({ type: "verify", answerId: "request" })}>Retry request verification</button>}
      </div></div>}
    {(pending || failure || notice || cooling || fallbackAttempted) && <div className="workspace-feedback" ref={feedback} tabIndex={-1}>
      {pending && <div className="feedback" role="status"><LoaderCircle size={18} className="spin" /><span><strong>{pending === "analyse" ? "Analysing the request" : pending === "resolve" ? "Recording your decision" : pending === "verify" ? "Verifying recorded evidence" : "Applying the client answer"}</strong>
        <small>{pending === "analyse" ? "Analysis extracts requirements, checks source quotes, verifies their meaning and prepares a working brief." :
          "The evidence is checked before the analysis updates."}
          {pending !== "resolve" && provider?.includes("fallback") && " BriefReady may try GroqCloud if Gemini has an eligible temporary failure."}</small></span>
        <button className="text-link" type="button" onClick={() => controller.current?.abort()}>Cancel</button></div>}
      {fallbackAttempted && <div className="feedback" role="status"><span>BriefReady attempted the pending step with GroqCloud fallback.</span></div>}
      {failure && <div className="feedback error" role="alert"><TriangleAlert size={18} /><span>{failure.text}</span>{failure.operation && <button className="text-link" type="button" disabled={cooling && failure.operation.type !== "resolve"} onClick={() => void run(failure.operation!)}>Retry</button>}</div>}
      {cooling && <div className="feedback warning">
        <span className="sr-only" role="status">Analysis and clarification will be available after the cooldown.</span>
        <span role="timer" aria-live="off">Try again in {formatCooldown(cooldown)}.</span>
      </div>}
      {notice && <div className={`feedback ${noticeWarning ? "warning" : "success"}`} role="status"><span>{notice}</span></div>}
    </div>}
    {result && <div className="result-area" ref={resultsHeading} tabIndex={-1}>
      <div className={`result-layout${inspectorOpen ? " inspecting" : ""}`}>
        <aside className="work-sidebar" aria-label="Workspace sections">
          <div className="sidebar-summary">
            <div><span>{result.readiness.pendingVerification ? "Provisional readiness" : "Project readiness"}</span><strong>{result.readiness.percentage}%</strong></div>
            <div className="readiness-progress" role="progressbar" aria-hidden={view === "overview" || undefined}
              aria-label={result.readiness.pendingVerification ? "Provisional project readiness" : "Project readiness"} aria-valuenow={result.readiness.percentage} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${result.readiness.percentage}%` }} />
            </div>
          </div>
          <label className="mobile-view-select"><span>View</span>
            <select value={view} onChange={(event) => {
              const id = event.target.value as View;
              selectView(id);
              document.getElementById(`tab-${id}`)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
            }}>
              {navigation.map(({ title, views }) => <optgroup key={title} label={title}>
                {views.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </optgroup>)}
            </select>
          </label>
          <div className="result-nav" role="tablist" aria-label="Analysis views">
            {navigation.map(({ title, views }) => <div className="nav-group" role="presentation" key={title}>
              <p className="nav-group-title" aria-hidden="true">{title}</p>
              {views.map(({ id, label, icon: Icon }) => <button type="button" role="tab" id={`tab-${id}`}
                aria-selected={view === id} aria-controls="analysis-view" tabIndex={view === id ? 0 : -1}
                key={id} onClick={() => selectView(id)} onKeyDown={(event) => navigateTabs(event, id)}>
                <Icon size={16} aria-hidden="true" /><span>{label}</span>
                {!!navCounts[id] && <span className="nav-count" aria-hidden="true">{navCounts[id]}</span>}
              </button>)}
            </div>)}
          </div>
        </aside>
        <SourcePane sources={result.sources} sourceId={sourceId} evidence={evidence} open={inspectorOpen}
          selected={jump?.sourceId === sourceId ? jump : null} role={evidenceRole}
          onClose={closeInspector} onSource={setSourceId}
          onDecision={evidenceDecision && jump?.sourceId === sourceId ? () => {
            setInspectorOpen(false);
            reviewDecision(evidenceDecision);
          } : undefined} />
        <div className="result-panel">
          <div className="result-content" id="analysis-view" role="tabpanel" tabIndex={0} aria-labelledby={`tab-${view}`}>
            {view === "overview" && <Overview result={result} completed={done.length} version={lastVersion}
              onNavigate={(id) => { selectView(id); window.requestAnimationFrame(() => document.getElementById("analysis-view")?.focus()); }} />}
            {view === "requirements" && <Requirements result={result} onEvidence={showEvidence} decisionJump={decisionJump} onDismissJump={() => setDecisionJump(null)} />}
            {view === "audit" && <SemanticAudit result={result} onEvidence={showEvidence} onDecision={reviewDecision} />}
            {view === "risks" && <Risks result={result} onDecision={reviewDecision} onQuestion={openDependencyQuestion} />}
            {view === "checklist" && <Checklist result={result} done={done} onEvidence={showEvidence}
              onToggle={(id) => !pending && setDone((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])}
              onCopy={() => void copy(result.deliverables.map(({ id, description, qualityCheck }) => `- [${done.includes(id) ? "x" : " "}] ${qualityCheck ? description : deliverableLabel(description)}`).join("\n"), "Checklist")} />}
            {view === "questions" && <Questions result={result} answerKey={answerKey} answers={answers} onSelect={setAnswerKey}
              onDecision={reviewDecision} onEvidence={showEvidence}
              onAnswer={(id, value) => setAnswers((current) => ({ ...current, [id]: value }))} busy={!!pending || cooling}
              onSubmit={(questionId) => void run({ type: "clarify", questionId, answer: answers[questionId] })}
              onVerify={(answerId) => void run({ type: "verify", answerId })}
              onCopy={(text) => void copy(text ?? questionMessage(result.questions.filter(({ status }) => status === "open").map((question) => question.text)), text ? "Question" : "Client message")} />}
            {view === "dependencies" && <Dependencies result={result} onDecision={reviewDecision}
              onQuestion={openDependencyQuestion} onEvidence={showEvidence} />}
            {view === "history" && history && <History key={history.projectId} history={history} onEvidence={showEvidence} />}
            {view === "conflicts" && <Conflicts key={history?.projectId} result={result} busy={!!pending} cooling={cooling} onQuestion={openDependencyQuestion}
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
                <button type="button" className="button button-outline button-small" onClick={() => exportFile(() => downloadBrief(brief))}><Download size={16} /> Download Markdown</button>
                <button type="button" className="button button-outline button-small" onClick={() => exportFile(() => window.print())}><Printer size={16} /> Print / save PDF</button>
              </div>
            </>}
          </div>
        </div>
      </div>
      <div className="print-brief"><BriefDocument markdown={brief} /></div>
    </div>}
  </main>;
}
