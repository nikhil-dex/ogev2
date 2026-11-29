'use client';
import { ActionLoading } from '../components/loading-feedback.js';

import Link from 'next/link';
import { LegalLinks } from '../components/legal-layout';

import { useCallback, useEffect, useRef, useState } from 'react';
import SiteNavbar from '../components/site-navbar';
import ThemeToggle from '../components/theme-toggle';

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}
function dateLabel(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function ExtensionPage() {
  const [status, setStatus] = useState({ connected: false, expiresAt: null, createdAt: null });
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const reading = useRef(false);
  const mutation = useRef(false);
  const load = useCallback(async (silent = false) => {
    if (reading.current || mutation.current) return;
    reading.current = true;
    if (!silent) setLoading(true);
    setError('');
    try { setStatus(await readJson(await fetch('/api/extension-token', { cache: 'no-store' }))); }
    catch (err) { setError(err.message || 'Could not load extension status.'); }
    finally { reading.current = false; setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    const refresh = () => { if (active && document.visibilityState === 'visible') void load(true); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [load]);

  async function generate() {
    if (reading.current || mutation.current) return;
    mutation.current = true;
    setWorking(true); setError(''); setMessage(''); setToken('');
    try {
      const data = await readJson(await fetch('/api/extension-token', { method: 'POST', cache: 'no-store' }));
      setToken(data.token); setStatus({ connected: true, expiresAt: data.expiresAt, createdAt: data.createdAt });
      setMessage('Token created. Copy it into the extension now; it will not be shown again.');
    } catch (err) { setError(err.message || 'Could not generate token.'); }
    finally { mutation.current = false; setWorking(false); }
  }
  async function revoke() {
    if (!window.confirm('Revoke the current extension token? Connected capture and link features will stop working until you sign in again or generate a new token.')) return;
    if (reading.current || mutation.current) return;
    mutation.current = true;
    setWorking(true); setError(''); setMessage(''); setToken('');
    try { await readJson(await fetch('/api/extension-token', { method: 'DELETE', cache: 'no-store' })); setStatus({ connected: false, expiresAt: null, createdAt: null }); setMessage('Extension token revoked.'); }
    catch (err) { setError(err.message || 'Could not revoke token.'); }
    finally { mutation.current = false; setWorking(false); }
  }
  async function copyWebsiteAddress() {
    try { await navigator.clipboard.writeText(window.location.origin); setMessage('Website address copied. Paste it into the extension connection settings.'); }
    catch { setError('Clipboard unavailable. Copy the website address from your browser address bar.'); }
  }
  async function copyToken() {
    try { await navigator.clipboard.writeText(token); setMessage('Token copied. Paste it into the extension.'); }
    catch { setError('Clipboard access failed. Select and copy the token manually.'); }
  }

  return (
    <main className="shell oge-shell oge-feature-page oge-workflow-page">
      <ActionLoading active={working || loading} label={working ? 'Updating extension connection…' : 'Checking connection…'}/>
      <SiteNavbar actions={<><Link className="oge-signin" href="/settings">Settings <span aria-hidden="true">↗</span></Link><ThemeToggle /></>} />
      <section className="oge-notes-hero oge-workflow-hero">
        <div className="oge-eyebrow"><span className="oge-status-dot" /> OGE FOR YOUR BROWSER</div>
        <h1>Learn as you <span>browse.</span></h1>
        <p className="oge-hero-copy">Bring notes, bookmarks, learning playlists and study time into your Oge workspace. Sign in once from the browser extension and keep your tools close.</p>
      </section>

      <section className="oge-workflow-summary" aria-label="Extension overview">
        <div className="oge-workflow-stat"><span className="oge-section-kicker">ACCOUNT AUTHORIZATION</span><strong>{loading ? 'Checking…' : error ? 'Check status' : status.connected ? 'Authorized' : 'Not authorized'}</strong><span>{status.connected ? 'An active account token exists' : 'Sign in from the extension'}</span></div>
        <div className="oge-workflow-stat"><span className="oge-section-kicker">VALID UNTIL</span><strong>{status.connected ? dateLabel(status.expiresAt) : '—'}</strong><span>Authorization expires after 90 days</span></div>
        <div className="oge-workflow-stat"><span className="oge-section-kicker">DEFAULT WEBSITE</span><strong className="oge-extension-domain">oge.noyau.in</strong><span>Automatically selected in the popup</span></div>
      </section>

      <section className="oge-extension-content oge-extension-content-refined oge-extension-hub">
        <article className="oge-extension-instructions oge-workflow-card">
          <span className="oge-section-kicker">GET STARTED</span><h2>Set up your browser.</h2>
          <ol className="oge-extension-steps">
            <li><span>01</span><div><strong>Install the extension</strong><p>Get the repository files, then open <code>chrome://extensions</code>, enable Developer mode and select Load unpacked. Choose the <code>extension/</code> folder.</p><a className="oge-primary-link" href="https://github.com/nikhil-dex/ogev2/tree/main/extension" target="_blank" rel="noreferrer">View extension source ↗</a></div></li>
            <li><span>02</span><div><strong>Sign in to Oge</strong><p>Click the extension in your toolbar. Select Account → Sign in to Oge and follow the authorization flow. No token copying is required.</p></div></li>
            <li><span>03</span><div><strong>Start capturing</strong><p>Reload your open tabs after installation. Use the toolbar popup for saved pages and profile links, or the floating toolbelt for notes and learning tools.</p></div></li>
          </ol>
          <p className="oge-settings-note">Already installed? Update your local extension files and click Reload in Chrome&apos;s extension manager.</p>
        </article>

        <div className="oge-extension-management">
          <article className="oge-extension-card oge-workflow-card">
            <div className="oge-workflow-card-title"><span className="oge-workflow-icon" aria-hidden="true">↗</span><div><span className="oge-section-kicker">YOUR ACCOUNT</span><h2>{loading ? 'Checking authorization' : error ? 'Manage authorization' : status.connected ? 'Account authorized.' : 'Connect your account.'}</h2></div></div>
            <p className="oge-muted">{status.connected ? 'Authorized on ' + dateLabel(status.createdAt) + '. Reconnect from the extension to renew access.' : 'Open the browser extension and sign in with your Oge account.'}</p>
            <p className="oge-settings-note">Authorization status reflects the account token, not whether this particular browser has the extension installed.</p>
            <div className="oge-note-editor-actions oge-extension-actions"><button type="button" className="oge-primary-link" onClick={() => load()} disabled={working || loading}>Refresh status ↻</button>{status.connected && <button type="button" className="oge-danger-link" onClick={revoke} disabled={working}>Revoke token</button>}</div>
            {error && <p className="oge-form-error" role="alert">{error}</p>}{message && <p className="oge-form-success" role="status">{message}</p>}
            <details className="oge-extension-advanced">
              <summary>Advanced connection settings</summary>
              <p className="oge-muted">Use manual tokens only if direct sign-in is unavailable. Generating a token replaces the current authorization. For another trusted Oge installation, use its website address.</p>
              <div className="oge-extension-actions">
                <button type="button" className="oge-primary-link" onClick={copyWebsiteAddress}>Copy website address</button>
                <button type="button" className="oge-primary-link" onClick={generate} disabled={working || loading}>{working ? 'Working…' : status.connected ? 'Rotate token ↻' : 'Generate token →'}</button>
              </div>
              {token && <div className="oge-token-panel oge-token-panel-refined"><label htmlFor="extension-token">YOUR ONE-TIME TOKEN</label><textarea id="extension-token" value={token} readOnly rows={3} onFocus={(event) => event.target.select()} /><div className="oge-token-actions"><button className="oge-primary-link" type="button" onClick={copyToken}>Copy token <span aria-hidden="true">▣</span></button><span>Do not share this token.</span></div></div>}
            </details>
          </article>
          <article className="oge-extension-card oge-workflow-card">
            <span className="oge-section-kicker">YOUR BROWSER TOOLKIT</span><h2>Work without switching tabs.</h2>
            <div className="oge-extension-capabilities">
              <div><strong>Quick capture</strong><span>Write notes while reading or watching videos.</span></div>
              <div><strong>Saved Links</strong><span>Save useful pages to your workspace.</span></div>
              <div><strong>Learning Tracks</strong><span>Manage playlists and track progress when enabled.</span></div>
              <div><strong>Study timer &amp; profile links</strong><span>Time study sessions and access your saved profiles.</span></div>
            </div>
          </article>
        </div>
      </section>
      <footer className="oge-footer"><Link className="oge-brand oge-footer-brand" href="/"><span className="oge-brand-mark">O</span><span>OgeNotes</span></Link><LegalLinks /><Link href="/saved-links">Saved Links ↗</Link></footer>
    </main>
  );
}
