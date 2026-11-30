import Link from 'next/link';
import ThemeToggle from './theme-toggle';
import SiteFooter from './site-footer';


export default function LegalLayout({ title, intro, children, kicker = 'OGE · TRUST & TRANSPARENCY', updatedAt = '29 November 2026' }) {
  return (
    <main className="shell oge-shell oge-legal-page">
      <header className="oge-legal-header">
        <Link className="oge-brand" href="/"><span className="oge-brand-mark oge-artwork-mark" aria-hidden="true" /><span>Oge</span></Link>
        <div className="oge-legal-header-actions"><Link href="/register">Open Oge ↗</Link><ThemeToggle /></div>
      </header>
      <article className="oge-legal-document">
        <div className="oge-section-kicker">{kicker}</div>
        <h1>{title}</h1>
        {updatedAt && <p className="oge-legal-date">Updated {updatedAt}</p>}
        <p className="oge-legal-intro">{intro}</p>
        {children}
      </article>
      <SiteFooter compact />
    </main>
  );
}
