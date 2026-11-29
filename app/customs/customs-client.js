'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { sessionFetch, invalidateSessionCache } from '../../lib/session-api-cache.js';
import SiteNavbar from '../components/site-navbar';

export default function CustomsClient({ connected, initialRefresh = false }) {
  const [customs, setCustoms] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(connected);
  const epoch = useRef(0);
  const load = useCallback(async (refresh = false) => {
    const id = ++epoch.current;
    setLoading(true);
    setError('');
    try {
      if (refresh) invalidateSessionCache('/api/vault/customs');
      const response = refresh
        ? await fetch('/api/vault/customs?refresh=true', { cache: 'no-store' })
        : await sessionFetch('/api/vault/customs', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Could not load Customs.');
      if (id === epoch.current) setCustoms(data);
    } catch (failure) {
      if (id === epoch.current) setError(failure.message || 'Could not check your Customs files. Check the GitHub Vault connection and try Refresh.');
    } finally {
      if (id === epoch.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active && connected) void load(initialRefresh); });
    return () => { active = false; epoch.current++; };
  }, [connected, initialRefresh, load]);
  return (
    <main className="shell oge-shell oge-retro-workspace">
      <SiteNavbar actions={<Link className="oge-signin" href="/">Back to dashboard ↗</Link>} />
      <section className="oge-module-section" aria-labelledby="customs-title">
        <div className="oge-section-heading">
          <div><span className="oge-section-kicker">YOUR PRIVATE GITHUB VAULT</span>
            <h1 id="customs-title">Custom Pages<span>.</span></h1>
            <p>Your HTML pages, PDFs and images from the root <code>customs/</code> folder of your own Vault repository.</p>
          </div>
          {connected && <button type="button" className="oge-primary-link" disabled={loading} onClick={() => void load(true)}>↻ Refresh files</button>}
        </div>
        {!connected ? (
          <div className="home-dashboard-empty">
            <strong>Connect your GitHub Vault first.</strong>
            <p>Customs reads files from your private Vault repository, not from OgeV2 source code.</p>
            <Link className="home-dashboard-action-link" href="/vault">Open Vault setup →</Link>
          </div>
        ) : loading && !customs ? <p role="status">Loading Customs…</p> : error && !customs ? <p className="home-dashboard-error" role="status">{error}</p> : !customs?.exists ? (
          <div className="home-dashboard-empty">
            <strong>No customs folder detected yet.</strong>
            <p>Create a folder named <code>customs</code> at the root of your private <code>ogenotes-vault</code> repository, commit an HTML, PDF or image file, then click Refresh files.</p>
          </div>
        ) : customs.files.length ? (
          <div className="hub-grid oge-module-grid">
            {customs.files.map((file) => (
              <a key={file.name} className="hub-card oge-module-card" href={file.url}
                target="_blank" rel="noopener noreferrer">
                <div className="oge-module-card-top"><span className="oge-module-icon" aria-hidden="true">{file.type === 'html' ? '⌘' : file.type === 'pdf' ? '▤' : '▧'}</span><span className="hub-card-kicker">{file.type.toUpperCase()}</span></div>
                <h3>{file.title} <span aria-hidden="true">↗</span></h3>
                <p>{file.name}</p><span className="hub-card-link">Open file →</span>
              </a>
            ))}
          </div>
        ) : <p className="home-dashboard-empty">The folder exists but has no supported files yet.</p>}
        {error && customs && <p className="home-dashboard-error" role="status">{error}</p>}
        {customs?.stale && <p className="home-dashboard-error" role="status">GitHub is temporarily unavailable. Showing the last indexed file list; previews still require GitHub access. Try Refresh again later.</p>}
        {customs && <p className="oge-settings-note">Last checked: {new Date(customs.indexedAt).toLocaleString('en-IN')}. {customs.source === 'index' ? 'Using the saved file index.' : 'Indexed from GitHub Vault.'} Files stay in GitHub; MongoDB stores only the file list.</p>}
      </section>
    </main>
  );
}
