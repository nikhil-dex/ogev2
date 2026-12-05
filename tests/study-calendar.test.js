import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarToday, reminderFields, yearCells } from '../lib/study-calendar.js';

test('calendar days start at Indian midnight and year grid aligns Mondays', () => {
  assert.equal(calendarToday(new Date('2026-12-31T18:30:00Z')), '2027-01-01');
  const days = yearCells(2024);
  assert.equal(days[0], '2024-01-01');
  assert.equal(days.length, 366);
  assert.equal(yearCells(2023)[6], '2023-01-01');
  assert.equal(days.at(-1), '2024-12-31');
});

test('reminder fields require real date-only values and supported categories', () => {
  const reminder = { type:'assessment', date:'2028-02-29', title:' ML assessment ' };
  assert.equal(reminderFields(reminder).title, 'ML assessment');
  for (const bad of [{ date:'2027-02-29' }, { date:'2026-12-00' }, { type:'constructor' }, { title:' ' }])
    assert.equal(reminderFields({ ...reminder, ...bad }), null);
});
