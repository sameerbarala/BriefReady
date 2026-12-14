import Link from "next/link";
import { ArrowRight, Check, CircleHelp, FileText, GitFork, History, Quote, ShieldCheck, TriangleAlert } from "lucide-react";
import { Footer, Header } from "../components/site";
import { providerDisplayName } from "../lib/server/provider-config";

export const dynamic = "force-dynamic";

const capabilities = [
  { title: "Evidence audit", icon: ShieldCheck, body: "Trace claims to exact client quotes and see which ones need human review." },
  { title: "Requirement dependencies", icon: GitFork, body: "Find the decisions blocking work and see which activities are ready to plan." },
  { title: "Conflicts and version history", icon: History, body: "Review conflicting commitments, record decisions and compare versions of the brief." },
];

const workflow = [
  ["Paste a request", "Start with a client email, message or notes."],
  ["Review the evidence", "Check confirmed scope, unclear wording and missing decisions."],
  ["Resolve blockers", "Ask client questions and settle conflicting commitments."],
  ["Share the brief", "Edit the draft, track changes and export it."],
];

function Example() {
  return <figure className="hero-visual" aria-label="Fictional example of a studio website analysis">
    <figcaption className="visual-caption"><span>EXAMPLE ANALYSIS</span><span>Fictional sample</span></figcaption>
    <div className="preview-window">
      <div className="preview-header"><div className="preview-icon"><FileText size={19} aria-hidden="true" /></div><div><h2>Studio website</h2><p>Requirements review</p></div></div>
      <blockquote className="preview-source"><Quote size={16} aria-hidden="true" /><p>“I need a <mark>five-page website</mark> with a contact form. I want it to feel modern.”</p></blockquote>
      <dl className="preview-list">
        <div><dt className="status confirmed"><Check size={13} aria-hidden="true" /> Confirmed</dt><dd>Five-page website</dd></div>
        <div><dt className="status unclear"><CircleHelp size={13} aria-hidden="true" /> Unclear</dt><dd>“Modern” visual direction</dd></div>
        <div><dt className="status missing"><TriangleAlert size={13} aria-hidden="true" /> Missing</dt><dd>Launch deadline</dd></div>
      </dl>
      <div className="preview-foot"><span><Quote size={14} aria-hidden="true" /> Original request</span><span>3 sample decisions</span></div>
    </div>
  </figure>;
}

export default function LandingPage() {
  const provider = providerDisplayName();
  return <>
    <Header />
    <main id="main">
      <section className="shell hero">
        <div className="hero-copy">
          <h1>Turn vague requests into <em>clear project briefs.</em></h1>
          <p>Turn client emails and messages into requirements you can build from. Verify the evidence, resolve blockers and export an agreed scope.</p>
          <div className="hero-actions">
            <Link className="button button-primary" href="/workspace">Analyse a Request <ArrowRight size={17} aria-hidden="true" /></Link>
            <Link className="button button-outline" href="/workspace?example=travel">Try an example</Link>
          </div>
          <div className="hero-note"><ShieldCheck size={16} aria-hidden="true" /> No account required</div>
        </div>
        <Example />
      </section>
      <section className="signals-section" id="product" aria-labelledby="capability-title">
        <div className="shell">
          <div className="section-heading"><h2 id="capability-title">Review the scope before you build</h2></div>
          <div className="signal-grid">{capabilities.map(({ title, icon: Icon, body }) => <article className="signal-card" key={title}>
            <span className="signal-icon"><Icon size={20} aria-hidden="true" /></span><h3>{title}</h3><p>{body}</p>
          </article>)}</div>
        </div>
      </section>
      <section className="shell process-section" id="how-it-works">
        <div className="section-heading"><h2>How it works</h2></div>
        <ol className="workflow-list">{workflow.map(([title, body]) => <li className="step" key={title}>
          <h3>{title}</h3><p>{body}</p>
        </li>)}</ol>
      </section>
      <section className="shell privacy-section" id="privacy">
        <div><h2>Project privacy</h2><p>{provider ? `Extraction and semantic verification may send your request and client answers to ${provider}.` : "Live analysis requires a configured AI provider."} BriefReady doesn’t save drafts by default. You can opt in to recover project text, answers, history, drafts and checklist progress after refreshing this browser tab. Closing the tab usually clears it. Clear saved projects on shared devices. Submit only non-sensitive business material.{provider?.includes("Google Gemini") && " Gemini is for eligible adults using it professionally. Google may use unpaid inputs and outputs to improve its products, including through human review."}</p></div>
        <Link className="button button-outline" href="/workspace">Open workspace <ArrowRight size={17} aria-hidden="true" /></Link>
      </section>
    </main>
    <Footer />
  </>;
}
