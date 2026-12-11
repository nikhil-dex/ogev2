import { cookies } from 'next/headers';
import { auth } from '../auth.js';
import { getDatabase } from './mongodb.js';
import { readNotesView, viewCookie } from './android-notes-view.js';

// Opt in only from the Notes page and its existing APIs.
export async function notesViewAuth() {
  const session = await auth();
  if (session) return session;
  const credential = (await cookies()).get(viewCookie)?.value;
  if (!credential) return null;
  return readNotesView(await getDatabase(), credential);
}
