import { dayObservances } from './calendar-observances.js';
import { calendarToday, categoryLabel, monthCells } from './study-calendar.js';

export async function calendarWidget(db, ownerId, saveDays = [], now = new Date()) {
  const today = calendarToday(now);
  const [year, month] = today.split('-').map(Number);
  const months = [-1, 0, 1].map(offset => monthCells(year, month - 1 + offset));
  const first = months[0].find(Boolean);
  const last = months[2].at(-1);
  const reminders = db.collection('calendarReminders');
  const [marks, upcoming] = await Promise.all([
    reminders.aggregate([
      { $match: { ownerId, date: { $gte: first, $lte: last } } },
      { $group: { _id: '$date', types: { $addToSet: '$type' } } },
    ]).toArray(),
    reminders.find({ ownerId, date: { $gte: today } }, { projection: { date: 1, title: 1, type: 1, customLabel: 1 } })
      .sort({ date: 1, title: 1, _id: 1 }).limit(3).toArray(),
  ]);
  const categories = new Map(marks.map(mark => [mark._id, mark.types.sort()]));
  const saved = new Set(saveDays);
  return {
    version: 1, today, timeZone: 'Asia/Kolkata',
    nextMidnight: new Date(Date.parse(today + 'T00:00:00+05:30') + 86400000).toISOString(),
    months: months.map(cells => ({
      month: cells.at(-1).slice(0, 7), mondayOffset: cells.findIndex(Boolean),
      days: cells.filter(Boolean).map(date => {
        const observances = dayObservances(date);
        return { date, saved: saved.has(date), types: categories.get(date) || [], ...(observances.length ? { observances } : {}) };
      }),
    })),
    upcoming: upcoming.map(event => ({
      id: event._id, title: event.title, date: event.date, type: event.type, category: categoryLabel(event),
      daysUntil: Math.round((Date.parse(event.date) - Date.parse(today)) / 86400000),
      href: '/calendar?date=' + event.date,
    })),
  };
}
