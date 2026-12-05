import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Braces, Check, CircleHelp, ClipboardPenLine, FileText, Quote, ShieldCheck, TriangleAlert } from "lucide-react";
import { Footer, Header } from "../components/site";

const signals = [
  { title: "Confirmed", cls: "confirmed", Icon: Check, body: "Explicit requirements backed by exact quotes from the client’s request." },
  { title: "Unclear", cls: "unclear", Icon: CircleHelp, body: "Details the client mentioned that still need an answer or a shared definition." },
  { title: "Missing", cls: "missing", Icon: TriangleAlert, body: "Decisions that matter for this project and are still open." },
];
const steps = [
  { title: "Paste the request", body: "Start with a client email, message or rough project description.", Icon: ClipboardPenLine },
  { title: "Review the scope", body: "Check the evidence, sort out the risks and see what to ask first.", Icon: Quote },
  { title: "Shape the brief", body: "Add client answers, edit the draft and share the scope you agree on.", Icon: FileText },
];

function Example() {
  return <div className="hero-visual" aria-label="Example analysis of a studio website request">
    <div className="visual-caption"><span><span className="preview-dot" /> EXAMPLE ANALYSIS</span><Braces size={17} /></div>
    <div className="preview-window">
      <div className="preview-header"><div className="preview-icon"><FileText size={19} /></div><div><h2>Studio website</h2><p>Scope overview</p></div></div>
      <div className="preview-source"><Quote size={16} /><p>“I need a <mark>five-page website</mark> with a contact form. I want it to feel modern.”</p></div>
      <div className="preview-list">
        <div><span className="status confirmed"><Check size={13} /> Confirmed</span><span>Five-page website</span></div>
        <div><span className="status unclear"><CircleHelp size={13} /> Unclear</span><span>“Modern” visual direction</span></div>
        <div><span className="status missing"><TriangleAlert size={13} /> Missing</span><span>Launch deadline</span></div>
      </div>
      <div className="preview-foot"><span><Quote size={13} /> Source quotes available</span><span>Example brief <ArrowUpRight size={13} /></span></div>
    </div>
  </div>;
}

export default function LandingPage() {
  return <>
    <Header />
    <main id="main">
      <section className="shell hero">
        <div className="hero-copy">
          <div className="intro-label"><span /> THE PROJECT INTAKE WORKSPACE</div>
          <h1>Start with a<br className="desktop-break" /> <em>clear brief.</em></h1>
          <p>Turn a rough client request into an editable project brief. See what’s confirmed, what needs a question, and what to agree on before work begins.</p>
          <div className="hero-actions"><Link className="button button-primary" href="/workspace">Analyse a Request <ArrowRight size={18} /></Link><a className="button button-text" href="#how-it-works">See how it works <ArrowDown size={16} /></a></div>
          <div className="hero-note"><ShieldCheck size={16} /> Free to use · No account required</div>
        </div>
        <Example />
      </section>
      <section className="signals-section" aria-labelledby="signals-title">
        <div className="shell">
          <div className="section-heading"><h2 id="signals-title">See where the scope stands.</h2><p>Every decision has a status you can act on.</p></div>
          <div className="signal-grid">{signals.map(({ title, cls, Icon, body }) => <article className="signal-card" key={title}>
            <span className={`signal-icon ${cls}`}><Icon size={20} /></span><h3>{title}</h3><p>{body}</p>
          </article>)}</div>
        </div>
      </section>
      <section className="shell process-section" id="how-it-works">
        <div className="section-heading"><h2>From request to agreed scope.</h2><p>Keep the client’s original wording in view as the brief takes shape.</p></div>
        <div className="signal-grid">{steps.map(({ title, body, Icon }) => <article className="step" key={title}><Icon size={22} /><h3>{title}</h3><p>{body}</p></article>)}</div>
      </section>
      <section className="shell privacy-section" id="privacy">
        <div><ShieldCheck size={24} /><h2>Handle client details with care.</h2><p>Live analysis sends your request and any client answers to the configured external AI provider. BriefReady doesn’t save drafts after you close or reload the page. Remove confidential details you don’t need, and review the draft before sharing it.</p></div>
        <Link className="button button-primary" href="/workspace">Open workspace <ArrowRight size={17} /></Link>
      </section>
    </main>
    <Footer />
  </>;
}
