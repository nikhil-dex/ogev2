'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, useRef } from 'react';
import { sessionFetch } from '../../lib/session-api-cache.js';
import { mobileActiveTab, mobileWorkspaceRoute } from '../../lib/mobile-navigation.js';

const query = '(max-width: 640px)';
function subscribe(callback) {
  const media = window.matchMedia(query);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}
function mobileSnapshot() { return window.matchMedia(query).matches; }
function serverSnapshot() { return false; }

const paths = {
  home: 'M3 10 12 3l9 7v10H15v-6H9v6H3z',
  notes: 'M5 3h14v18H5z M9 7h6 M9 11h6 M9 15h4',
  links: 'M9 15 15 9 M8 16l-2 2a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0 M14 15a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-2 2',
  study: 'M20 7a8 8 0 1 0 0 10 M20 3v5h-5 M12 8v5l3 2',
  more: 'M5 5h5v5H5z M14 5h5v5h-5z M5 14h5v5H5z M14 14h5v5h-5z',
};
function TabIcon({ name }) {
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

function WorkspaceDock({ pathname }) {
  const [config, setConfig] = useState(null);
  const [openPath, setOpenPath] = useState(null);
  const trigger = useRef(null);
  const open = openPath === pathname;
  useEffect(() => {
    let active = true;
    async function load(force = false) {
      try {
        const response = await sessionFetch('/api/preferences/features', { cache: 'no-store' }, { force });
        const data = response.ok && !response.redirected ? await response.json() : null;
        if (active) setConfig(data?.mobileNavigation || null);
      } catch { /* Keep the last confirmed routes on a temporary outage. */ }
    }
    void load(open);
    const refresh = (event) => {
      if (!Array.isArray(event.detail) || event.detail.includes('preferences')) void load(true);
    };
    window.addEventListener('oge-session-read-refresh', refresh);
    return () => { active = false; window.removeEventListener('oge-session-read-refresh', refresh); };
  }, [pathname, open]);
  useEffect(() => {
    if (!open) return;
    function escape(event) {
      if (event.key === 'Escape') { setOpenPath(null); trigger.current?.focus(); }
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open]);

  const tabs = [
    { id: 'home', href: '/', label: 'Home' },
    ...(config ? [{ id: 'notes', href: config.notesHref, label: 'Notes' }] : []),
    { id: 'links', href: '/saved-links', label: 'Links' },
    ...(config?.revisionHref ? [{ id: 'study', href: config.revisionHref, label: 'Revision' }] : []),
  ];
  const active = mobileActiveTab(pathname);
  const more = [
    ...(config?.quickNotes ? [['Quick Notes', '/quick-notes']] : []),
    ...(config?.airnotes ? [['AirNotes', '/airnotes']] : []),
    ...(config?.calendar ? [['Study Calendar', '/calendar']] : []),
    ...(config?.tracks ? [['Learning Tracks', '/learning-tracks']] : []),
    ...(config?.historyHref ? [['Note History', config.historyHref]] : []),
    ...(config?.files ? [['My Files', '/files']] : []),
    ...(config?.customs ? [['Custom Pages', '/customs']] : []),
    ...(config?.backup ? [['Backup & Recovery', '/vault/backup']] : []),
    ...(config?.news ? [['News', '/news']] : []),
    ...(config?.dictionary ? [['Dictionary', '/dictionary']] : []),
    ...(config?.extension ? [['Browser Extension', '/extension']] : []),
    ['Tutorial', '/tutorial'], ['Profile', '/profile'], ['Settings', '/settings'],
  ];
  return <div className="oge-mobile-dock">
    {open && <>
      <button className="oge-dock-dismiss" type="button" aria-label="Close more routes" onClick={() => setOpenPath(null)} tabIndex={-1} />
      <nav id="oge-dock-more" className="oge-dock-more" aria-label="More workspace routes">
        <div className="oge-dock-more-heading"><strong>Workspace</strong><button type="button" onClick={() => { setOpenPath(null); trigger.current?.focus(); }} aria-label="Close menu">×</button></div>
        <div className="oge-dock-route-grid">{more.map(([label, href]) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined} onClick={() => setOpenPath(null)}>{label}<span aria-hidden="true">↗</span></Link>)}</div>
      </nav>
    </>}
    <nav className="oge-dock-tabs" aria-label="Mobile navigation">
      {tabs.map(({ id, href, label }) => <Link key={id} href={href} className={'oge-dock-tab' + (active === id ? ' is-active' : '')} aria-current={active === id ? 'page' : undefined} onClick={() => setOpenPath(null)}><TabIcon name={id}/><span>{label}</span></Link>)}
      <button ref={trigger} type="button" className={'oge-dock-tab' + (open || active === 'more' || !tabs.some(tab => tab.id === active) ? ' is-active' : '')} aria-expanded={open} aria-controls={open ? 'oge-dock-more' : undefined} onClick={() => setOpenPath(open ? null : pathname)}><TabIcon name="more"/><span>More</span></button>
    </nav>
  </div>;
}

export default function MobileNavigation() {
  const pathname = usePathname();
  const mobile = useSyncExternalStore(subscribe, mobileSnapshot, serverSnapshot);
  if (!mobile || !mobileWorkspaceRoute(pathname)) return null;
  return <WorkspaceDock pathname={pathname} />;
}
