'use server';
import { auth } from '../../../auth.js';
import { getDatabase } from '../../../lib/mongodb.js';
import { redirect } from 'next/navigation';
import { checkRateLimit } from '../../../lib/rate-limit.js';
import { pluginOAuthConfig, parseAuthorization, issuePluginCode } from '../../../lib/oge-plugin-oauth.js';

export async function authorizeChatGPT(formData) {
  const config = pluginOAuthConfig();
  const request = parseAuthorization(new URLSearchParams(String(formData.get('request') || '')), config);
  const session = await auth();
  if (!session?.user?.id) redirect('/register');
  const callback = new URL(request.redirectUri);
  callback.searchParams.set('iss', config.origin);
  if (request.state) callback.searchParams.set('state', request.state);
  if (formData.get('decision') !== 'allow') {
    callback.searchParams.set('error', 'access_denied');
    redirect(callback.toString());
  }
  const db = await getDatabase();
  const rate = await checkRateLimit(db, { scope: 'chatgpt-authorize', identifier: session.user.id, limit: 10, windowMs: 3600000 });
  if (!rate.allowed) throw new Error('Too many connection requests.');
  const code = await issuePluginCode(db, session.user.id, session.user.sessionVersion ?? 0, request);
  callback.searchParams.set('code', code);
  redirect(callback.toString());
}
