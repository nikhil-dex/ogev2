import { getDatabase } from '../../../../lib/mongodb.js';
import { issueNotesView } from '../../../../lib/android-notes-view.js';
import { tokenFilter } from '../../../../lib/android-session.js';

export async function POST(request) {
  const reply = (body, status) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  const auth = request.headers.get('authorization');
  if (!tokenFilter(auth)) return reply({}, 401);
  try {
    const view = await issueNotesView(await getDatabase(), auth);
    return view ? reply(view, 200) : reply({}, 401);
  } catch { return reply({}, 503); }
}
