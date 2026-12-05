import { auth } from '../../../../auth.js';
import { getDatabase } from '../../../../lib/mongodb.js';
import { ownerMutationFilter } from '../../../../lib/active-owner-mutation.js';
import { parseHomeModules, homeModuleVisible } from '../../../../lib/home-modules.js';
import { calendarWidget } from '../../../../lib/calendar-widget.js';

export const dynamic = 'force-dynamic';
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET() {
  try {
    const user = (await auth())?.user;
    if (!user?.id) return json({ error: 'Sign in to view your calendar.' }, 401);
    const db = await getDatabase();
    const account = await db.collection('users').findOne(ownerMutationFilter(user.id, { sessionVersion: user.sessionVersion }),
      { projection: { homeModules: 1, calendarSaveDays: 1 } });
    if (!account) return json({ error: 'Sign in again.' }, 401);
    if (!homeModuleVisible(parseHomeModules(account.homeModules), 'calendar')) return json({ enabled: false });
    return json({ enabled: true, ...await calendarWidget(db, user.id, account.calendarSaveDays) });
  } catch {
    return json({ error: 'Could not load calendar reminders.' }, 503);
  }
}
