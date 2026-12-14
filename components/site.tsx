import Link from "next/link";
import { ArrowUpRight, Layers3 } from "lucide-react";

const repository = "https://github.com/sameerbarala/BriefReady";

export function Brand() {
  return <Link href="/" className="brand" aria-label="BriefReady home">
    <span className="brand-icon"><Layers3 size={19} strokeWidth={2} aria-hidden="true" /></span>
    <span>BriefReady</span>
  </Link>;
}

export function Header({ workspace = false }: { workspace?: boolean }) {
  return <header className="site-header">
    <div className="shell header-inner">
      <Brand />
      {workspace ? <span className="workspace-label">Workspace</span> :
        <nav aria-label="Main navigation">
          <Link className="nav-link nav-about" href="/#product">Product</Link>
          <Link className="nav-link nav-about" href="/#how-it-works">How it works</Link>
          <a className="nav-link nav-about" href={repository}>GitHub</a>
          <Link className="button button-outline nav-cta" href="/workspace">Open workspace <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </nav>}
    </div>
  </header>;
}

export function Footer() {
  return <footer className="site-footer">
    <div className="shell footer-inner">
      <Brand />
      <p>Built by SoloByte for CodeAstra India 2026.</p>
      <nav aria-label="Footer navigation"><a href={repository}>GitHub</a><Link href="/#privacy">Privacy</Link></nav>
    </div>
  </footer>;
}
