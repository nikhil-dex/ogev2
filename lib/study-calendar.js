export const calendarTypes = Object.freeze({
  exam: 'Exam', interview: 'Interview', assessment: 'Online assessment',
  study: 'Study plan', deadline: 'Custom deadline', custom: 'Custom category',
});

const istDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});
export const calendarToday = (now = new Date()) => istDate.format(now);

export function validCalendarDate(day) {
  if (typeof day !== 'string' || !/^(20\d{2})-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function monthCells(year, month) {
  const first = Date.UTC(year, month, 1);
  const mondayOffset = (new Date(first).getUTCDay() + 6) % 7;
  const cells = Array(mondayOffset).fill(null);
  for (let t = first; t < Date.UTC(year, month + 1, 1); t += 86400000)
    cells.push(new Date(t).toISOString().slice(0, 10));
  return cells;
}

export function reminderFields(data) {
  if (!validCalendarDate(data?.date) || typeof data.type !== 'string' ||
      !Object.hasOwn(calendarTypes, data.type) || typeof data.title !== 'string') return null;
  const title = data.title.trim();
  if (!title || title.length > 160) return null;
  const customLabel = data.type === 'custom' && typeof data.customLabel === 'string' ? data.customLabel.trim() : '';
  if (data.type === 'custom' && (!customLabel || customLabel.length > 60)) return null;
  return { date: data.date, type: data.type, title, customLabel: customLabel || null };
}

export function categoryLabel(event) {
  return event.type === 'custom' ? event.customLabel || calendarTypes.custom : calendarTypes[event.type];
}
