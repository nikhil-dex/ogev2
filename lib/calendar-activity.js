import { calendarToday } from './study-calendar.js';

// Store only distinct activity dates on the owning account. One atomic update
// handles duplicate saves, concurrent devices and the rolling two-year window.
export function markCalendarSave(db, ownerFilter, options = {}, now = new Date()) {
  const day = calendarToday(now);
  const cutoff = calendarToday(new Date(now.getTime() - 730 * 86400000));
  return db.collection('users').updateOne({ ...ownerFilter, calendarSaveDays: { $ne: day } }, [{ $set: {
    calendarSaveDays: { $setUnion: [[day], { $filter: {
      input: { $ifNull: ['$calendarSaveDays', []] }, as: 'day', cond: { $gte: ['$$day', cutoff] },
    } }] },
  } }], options);
}
