import { auth } from '../../../auth.js';
import { getDatabase } from '../../../lib/mongodb.js';
import { withActiveOwnerMutation, ownerMutationFilter } from '../../../lib/active-owner-mutation.js';
import { checkOwnerMutationLimit, rateLimitResponse } from '../../../lib/rate-limit.js';
import { readLimitedBody } from '../../../lib/read-limited-body.js';
import { reminderFields, calendarToday } from '../../../lib/study-calendar.js';

export const dynamic = 'force-dynamic';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

async function calendar(request) {
  try {
    const user = (await auth())?.user;
    if (!user?.id) return json({ error: 'Sign in to open your calendar.' }, 401);
    const ownerId = user.id;
    const credentials = { sessionVersion: user.sessionVersion };
    const db = await getDatabase();
    const reminders = db.collection('calendarReminders');
    if (request.method === 'GET') {
      const year = new URL(request.url).searchParams.get('year');
      if (!/^20\d{2}$/.test(year || '')) return json({ error: 'Choose a valid year.' }, 400);
      const account = await db.collection('users').findOne(ownerMutationFilter(ownerId, credentials),
        { projection: { calendarSaveDays: 1 } });
      if (!account) return json({ error: 'Sign in again.' }, 401);
      const events = await reminders.find({ ownerId, date: { $gte: year + '-01-01', $lte: year + '-12-31' } },
        { projection: { title: 1, date: 1, type: 1, customLabel: 1, version: 1 } }).sort({ date: 1, title: 1 }).toArray();
      const cutoff = calendarToday(new Date(Date.now() - 730 * 86400000));
      return json({ events, days: (account.calendarSaveDays || []).filter(day => day.startsWith(year + '-') && day >= cutoff) });
    }
    const limit = await checkOwnerMutationLimit(db, ownerId, 'calendar');
    if (!limit.allowed) return rateLimitResponse(limit);
    let data;
    try { data = JSON.parse(await readLimitedBody(request, 4096)); }
    catch (error) { return json({ error: 'Invalid reminder request.' }, error?.status || 400); }
    if (typeof data?.id !== 'string' || !uuid.test(data.id)) return json({ error: 'Invalid reminder ID.' }, 400);
    const create = request.method === 'POST';
    const remove = request.method === 'DELETE';
    const fields = remove ? null : reminderFields(data);
    if (!remove && data.type === 'custom' && (typeof data.customLabel !== 'string' || !data.customLabel.trim() || data.customLabel.trim().length > 60))
      return json({ error: 'Enter a custom category of 1–60 characters.' }, 400);
    if (!remove && !fields) return json({ error: 'Enter a real date, a category and a title of up to 160 characters.' }, 400);
    if (!create && (!Number.isSafeInteger(data.version) || data.version < 1))
      return json({ error: 'Reload this reminder before editing.' }, 400);
    return await withActiveOwnerMutation(db, ownerId, async session => {
      const filter = { ownerId, _id: data.id };
      if (create) {
        const existing = await reminders.findOne(filter, { session });
        if (existing) return existing.date === fields.date && existing.title === fields.title && existing.type === fields.type && (existing.customLabel ?? null) === fields.customLabel
          ? json({ saved: true }) : json({ error: 'This reminder already exists. Refresh your calendar.' }, 409);
      }
      const versioned = { ...filter, version: data.version };
      if (remove) {
        if ((await reminders.deleteOne(versioned, { session })).deletedCount) return json({ deleted: true });
      } else {
        const expiresAt = new Date(Date.parse(fields.date + 'T00:00:00+05:30') + 366 * 86400000);
        if (expiresAt.getTime() <= Date.now())
          return json({ error: 'Choose a date within the past year or in the future.' }, 400);
        if (create) {
          await reminders.insertOne({ ...filter, ...fields, version: 1, expiresAt }, { session });
          return json({ saved: true }, 201);
        }
        if ((await reminders.updateOne(versioned, { $set: { ...fields, expiresAt }, $inc: { version: 1 } }, { session })).matchedCount)
          return json({ saved: true });
      }
      return json({ error: 'This reminder changed. Refresh your calendar before editing.' }, 409);
    }, credentials);
  } catch (error) {
    console.error('Calendar request failed:', error?.name);
    return json({ error: 'Calendar unavailable. Please try again.' }, 503);
  }
}
export { calendar as GET, calendar as POST, calendar as PUT, calendar as DELETE };
