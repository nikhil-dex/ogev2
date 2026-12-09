import Link from 'next/link';

export default function SiteFooter({ compact = false, children = null }) {
  return (
    <footer className={compact ? 'oge-site-footer oge-site-footer-compact' : 'oge-site-footer'}>
      <div className="oge-site-footer-brand">
        <Link href="/" className="oge-site-footer-home" aria-label="Oge home"><span className="oge-site-footer-mark oge-artwork-mark" aria-hidden="true" /><strong>Oge</strong></Link>
        <span className="oge-site-footer-copyright">© 2026 Oge</span>
      </div>
      <nav className="oge-site-footer-links" aria-label="Legal and support">
        <Link href="/tutorial">Tutorial</Link>
        <Link href="/privacy">Privacy Policy</Link>
        <Link href="/terms">Terms of Use</Link>
        <Link href="/support">Support</Link>
        {children}
      </nav>
    </footer>
  );
}
