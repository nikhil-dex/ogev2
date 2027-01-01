import { calendarToday } from './study-calendar.js';

export const activityModules = Object.freeze({
  home: 'Home',
  notes: 'Notes',
  'quick-notes': 'Quick Notes',
  airnotes: 'AirNotes',
  files: 'My Files',
  'saved-links': 'Saved Links',
  'learning-tracks': 'Learning Tracks',
  calendar: 'Study Calendar',
  revision: 'Revision & Study',
  'note-history': 'Note History',
  'backup-recovery': 'Backup & Recovery',
  extension: 'Browser Extension settings',
  customs: 'Custom Pages',
  news: 'News',
  dictionary: 'Dictionary',
});

const routes = new Map([
  ['/', 'home'],
  ...['notes', 'quick-notes', 'airnotes', 'files', 'saved-links', 'learning-tracks',
    'calendar', 'revision', 'extension', 'customs', 'news', 'dictionary'].map(id => ['/' + id, id]),
  ['/vault/notes', 'notes'],
  ['/vault/capture', 'quick-notes'],
  ['/vault/standalone-editor', 'quick-notes'],
  ['/vault/study', 'revision'],
  ['/revision-history', 'note-history'],
  ['/vault/history', 'note-history'],
  ['/vault/backup', 'backup-recovery'],
  ['/vault/recovery', 'backup-recovery'],
]);

export function activityModuleForPath(path) {
  return routes.get(path) ?? null;
}

export function isActivityModule(value) {
  return typeof value === 'string' && Object.hasOwn(activityModules, value);
}

export function activityDay(now = new Date(), offset = 0) {
  return shiftActivityDay(calendarToday(now), offset);
}

export function shiftActivityDay(day, offset) {
  const date = new Date(day + 'T00:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function activityDayStart(day) {
  return new Date(day + 'T00:00:00+05:30');
}
