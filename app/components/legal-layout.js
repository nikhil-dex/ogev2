import Link from 'next/link';
import ThemeToggle from './theme-toggle';

export function LegalLinks() {
  return <nav className="oge-legal-links" aria-label="Legal and support"><Link href="/privacy">Privacy Policy</Link><Link href="/terms">Terms of Use</Link><Link href="/support">Support</Link></nav>;
}

export default function LegalLayout({ title, intro, children }) {
  return (
    <main className="shell oge-shell oge-legal-page">
      <header className="oge-legal-header">
        <Link className="oge-brand" href="/"><span className="oge-brand-mark" aria-hidden="true">O</span><span>Oge</span></Link>
        <div className="oge-legal-header-actions"><Link href="/register">Open Oge ↗</Link><ThemeToggle /></div>
      </header>
      <article className="oge-legal-document">
        <div className="oge-section-kicker">OGE · TRUST &amp; TRANSPARENCY</div>
        <h1>{title}</h1>
        <p className="oge-legal-date">Updated 29 November 2026</p>
        <p className="oge-legal-intro">{intro}</p>
        {children}
      </article>
      <footer className="oge-legal-footer"><span>Oge &amp; OgeFloat</span><LegalLinks /></footer>
    </main>
  );
}
