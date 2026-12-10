'use client';
import { sessionFetch } from '../../lib/session-api-cache.js';

import Link from 'next/link';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import PixelStrip from './pixel-strip';
import UpdateNotifications from './update-notifications.js';

const links = [
  { href: '/notes', label: 'Notes' },
  { href: '/news', label: 'News' },
  { href: '/tutorial', label: 'Tutorial' },
  { href: '/profile', label: 'Profile' },
];

export default function SiteNavbar({ actions = null, notesHref = '/notes', showNews = null }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [newsPreference, setNewsPreference] = useState(null);
  useEffect(() => {
    if (showNews !== null) return;
    let cancelled = false;
    sessionFetch('/api/preferences/features', { cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .then((result) => { if (!cancelled && typeof result?.news === 'boolean') setNewsPreference(result.news); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [showNews]);
  const newsEnabled = showNews ?? newsPreference ?? true;
  return <><header className="site-navbar">
    <Link className="brand" href="/" aria-label="OgeNotes home" onClick={() => setMenuOpen(false)}><span className="brand-mark oge-artwork-mark" aria-hidden="true" /><span>Oge<span className="brand-light">Notes</span></span></Link>
    <button className="site-navbar-toggle" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="site-navbar-content" onClick={() => setMenuOpen((open) => !open)}><span aria-hidden="true">{menuOpen ? '×' : '☰'}</span></button>
    <div id="site-navbar-content" className={'site-navbar-content' + (menuOpen ? ' is-open' : '')}>
      <nav className="site-navbar-links" aria-label="Main navigation">{links.filter((link) => link.href !== '/news' || newsEnabled).map((link) => {
        const href = link.href === '/notes' ? notesHref : link.href;
        const active = href === '/' ? pathname === '/' :
          pathname === href || pathname.startsWith(href + '/');
        return <Link href={href} key={link.href} className={'site-navbar-link' + (active ? ' is-active' : '')} aria-current={active ? 'page' : undefined} onClick={() => setMenuOpen(false)}>{link.label}</Link>;
      })}</nav>
      {actions && <div className="site-navbar-actions">{actions}</div>}
    </div>
    <UpdateNotifications />
  </header><PixelStrip /></>;
}
