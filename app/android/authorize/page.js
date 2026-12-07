import { auth, signOut } from '../../../auth.js';
import { validProof } from '../../../lib/extension-authorization.js';
import { issueGrant } from '../../../lib/android-session.js';
import { getDatabase } from '../../../lib/mongodb.js';
import { checkRateLimit } from '../../../lib/rate-limit.js';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';
export default async function Authorize({ searchParams }) {
  const { challenge, state, status } = await searchParams;
  if (!validProof(challenge) || !validProof(state)) return <main className="shell"><h1>Open Oge on Android to sign in again.</h1></main>;
  const resume = '/android/authorize?' + new URLSearchParams({ challenge, state });
  const login = '/register?extensionReturn=' + encodeURIComponent(resume);
  const session = await auth();
  if (!session?.user?.id) redirect(login);
  const owner = session.user.id;
  async function approve() {
    'use server';
    const current = await auth();
    if (!current?.user?.id || current.user.id !== owner) redirect(resume);
    let code, problem;
    try {
      const db = await getDatabase();
      const limit = await checkRateLimit(db, { scope: 'android-login', identifier: owner, limit: 20, windowMs: 600000 });
      if (limit.allowed) code = await issueGrant(db, current, challenge);
      else problem = 'limited';
    } catch { problem = 'unavailable'; }
    if (problem) redirect(resume + '&status=' + problem);
    if (!code) await signOut({ redirectTo: login });
    redirect('/android/return#' + new URLSearchParams({ code, state }));
  }
  async function switchAccount() {
    'use server';
    await signOut({ redirectTo: login });
  }
  return <main className="shell"><h1>Sign in to Oge for Android</h1>
    <p>Continue on your phone as {session.user.email || session.user.name}?</p>
    {status === 'limited' && <p role="alert">Too many sign-in attempts. Try again in ten minutes.</p>}
    {status === 'unavailable' && <p role="alert">Couldn’t connect right now. Try again.</p>}
    <form action={approve}><button className="oge-google-button">Continue to Oge</button></form>
    <form action={switchAccount}><button className="study-button">Use a different account</button></form>
  </main>;
}
