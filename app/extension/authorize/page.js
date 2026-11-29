import { auth } from '../../../auth.js';
import { validAuthorizationRequest } from '../../../lib/extension-authorization.js';
import AuthorizeExtension from './authorize-client.js';
export const dynamic = 'force-dynamic';
export default async function Page({ searchParams }) {
  const q = await searchParams;
  const session = await auth();
  const input = {state:q.state,challenge:q.challenge,redirect:q.redirect};
  if (!session?.user?.id || !validAuthorizationRequest(input)) return <main className="shell"><h1>Invalid extension sign-in request</h1><p>Start again from your Oge extension.</p></main>;
  return <main className="shell oge-shell"><h1>Connect browser extension</h1><p>Signed in as {session.user.name || session.user.email || 'your Oge account'}.</p><p>Allow this browser extension to access your Notes, saved links and Learning Tracks. Connecting replaces your previous extension token.</p><AuthorizeExtension input={input}/></main>;
}
