'use server';
import { auth } from '../../auth.js';
import { getDatabase } from '../../lib/mongodb.js';
import { redirect } from 'next/navigation';
import { revokePluginGrant } from '../../lib/oge-plugin-oauth.js';

export async function disconnectChatGPT() {
  const session = await auth();
  if (!session?.user?.id) redirect('/register');
  if (!await revokePluginGrant(await getDatabase(), session.user.id, session.user.sessionVersion ?? 0)) redirect('/register');
  redirect('/chatgpt');
}
