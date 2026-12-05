import Link from "next/link";
import { ArrowUpRight, Layers3 } from "lucide-react";

export function Brand() {
  return <Link href="/" className="brand" aria-label="BriefReady home">
    <span className="brand-icon"><Layers3 size={19} strokeWidth={2} aria-hidden="true" /></span>
    <span>BriefReady<span className="brand-period">.</span></span>
  </Link>;
}

export function Header({ workspace = false }: { workspace?: boolean }) {
  return <header className="site-header">
    <div className="shell header-inner">
      <Brand />
      <nav aria-label="Main navigation">
        <Link className="nav-link nav-about" href="/#how-it-works">How it works</Link>
        <Link className="nav-link nav-about" href="/#privacy">Privacy</Link>
        {workspace ? <span className="workspace-label"><span />Workspace</span> :
          <Link className="button button-outline nav-cta" href="/workspace">Open workspace <ArrowUpRight size={15} /></Link>}
      </nav>
    </div>
  </header>;
}

export function Footer() {
  return <footer className="site-footer">
    <div className="shell footer-inner">
      <Brand />
      <p>Built by SoloByte for CodeAstra India 2026.</p>
      <Link href="/#privacy">Privacy</Link>
    </div>
  </footer>;
}
