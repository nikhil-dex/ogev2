import Link from 'next/link';
import { auth } from '../../../auth.js';
import { redirect } from 'next/navigation';
import { pluginOAuthConfig, parseAuthorization } from '../../../lib/oge-plugin-oauth.js';
import { authorizeChatGPT } from './actions.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Connect ChatGPT', robots: { index: false, follow: false } };

export default async function ChatGPTAuthorize({ searchParams }) {
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) for (const item of Array.isArray(value) ? value : [value]) if (typeof item === 'string') params.append(key, item);
  const config = pluginOAuthConfig();
  let request;
  try { request = parseAuthorization(params, config); } catch {
    return <main className="shell oge-shell oge-feature-page"><h1>Connection unavailable</h1><p>This ChatGPT authorization request is invalid or the plugin is not enabled.</p><Link href="/">Return to Oge</Link></main>;
  }
  const session = await auth();
  if (!session?.user?.id) redirect('/register?extensionReturn=' + encodeURIComponent('/chatgpt/authorize?' + params.toString()));
  return <main className="shell oge-shell oge-feature-page">
    <section className="oge-legal-document">
      <p className="oge-section-kicker">OGE · CONNECTED APPS</p><h1>Connect ChatGPT</h1>
      <p>Allow ChatGPT to access Notes in your Oge account ({session.user.email || session.user.name || 'signed-in account'}).</p>
      <ul>{request.scopes.includes('notes:read') && <li>Read subjects and saved Notes.</li>}{request.scopes.includes('notes:write') && <li>Create, edit and delete Notes. Only approve changes you intend to make.</li>}{request.scopes.includes('subjects:write') && <li>Create subjects in your connected GitHub Vault workspace. This does not permit subject deletion.</li>}{request.scopes.includes('subjects:delete') && <li>Remove empty subjects from your connected GitHub Vault when enabled. No note files are deleted; retired subjects can be restored in Oge.</li>}</ul>
      <p>Connecting replaces the previous ChatGPT connection. Access expires after 24 hours. You can revoke it in Oge Settings. Your browser extension authorization is separate.</p>
      <form action={authorizeChatGPT}><input type="hidden" name="request" value={params.toString()}/><div className="oge-settings-form-actions"><button className="oge-google-button" type="submit" name="decision" value="allow">Allow access</button><button className="oge-primary-link" type="submit" name="decision" value="deny">Cancel</button></div></form>
      <p><Link href="/privacy">Privacy Policy</Link> · <Link href="/terms">Terms of Use</Link></p>
    </section>
  </main>;
}
