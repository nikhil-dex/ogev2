import Link from 'next/link';
import { auth } from '../../auth.js';
import { getDatabase } from '../../lib/mongodb.js';
import { ownerMutationFilter } from '../../lib/active-owner-mutation.js';
import { pluginOAuthConfig } from '../../lib/oge-plugin-oauth.js';
import { disconnectChatGPT } from './actions.js';
import { redirect } from 'next/navigation';
import SiteNavbar from '../components/site-navbar';
import SiteFooter from '../components/site-footer';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'ChatGPT connection' };
export default async function ChatGPTConnection() {
  const session = await auth();
  if (!session?.user?.id) redirect('/register');
  const account = await (await getDatabase()).collection('users').findOne(ownerMutationFilter(session.user.id, { sessionVersion: session.user.sessionVersion }), { projection: { ogePluginGrant: 1, ogePluginCode: 1 } });
  if (!account) redirect('/register');
  const grant = account.ogePluginGrant;
  const active = grant && grant.sessionVersion === (session.user.sessionVersion ?? 0) && new Date(grant.expiresAt) > new Date();
  const config = pluginOAuthConfig();
  return <main className="shell oge-shell oge-feature-page">
    <SiteNavbar actions={<Link href="/settings">Settings ↗</Link>}/>
    <section className="oge-legal-document"><p className="oge-section-kicker">OGE · CONNECTED APPS</p><h1>ChatGPT</h1>
      <p>{active ? 'Account authorized' : 'Not connected'}</p>
      <p>{config ? 'Start the connection from your custom MCP plugin in ChatGPT once the server is available.' : 'ChatGPT plugin authorization is not enabled on this deployment.'}</p>
      {active && <p>Permissions: {grant.scopes.join(', ')}. Expires {new Date(grant.expiresAt).toISOString()}.</p>}
      {(grant || account.ogePluginCode) && <form action={disconnectChatGPT}><button className="oge-google-button" type="submit">Revoke ChatGPT access</button></form>}
      <p>Your OgeFloat connection is not affected.</p>
    </section><SiteFooter compact />
  </main>;
}
