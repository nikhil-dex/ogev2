import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarToday, reminderFields, monthCells, categoryLabel } from '../lib/study-calendar.js';

test('calendar days start at Indian midnight and year grid aligns Mondays', () => {
  assert.equal(calendarToday(new Date('2026-12-31T18:30:00Z')), '2027-01-01');
  const days = Array.from({ length: 12 }, (_, month) => monthCells(2024, month)).flat().filter(Boolean);
  assert.equal(days[0], '2024-01-01');
  assert.equal(days.length, 366);
  assert.equal(monthCells(2023, 0)[6], '2023-01-01');
  assert.equal(days.at(-1), '2024-12-31');
});

test('reminder fields require real date-only values and supported categories', () => {
  const reminder = { type:'assessment', date:'2028-02-29', title:' ML assessment ' };
  assert.equal(reminderFields(reminder).title, 'ML assessment');
  for (const bad of [{ date:'2027-02-29' }, { date:'2026-12-00' }, { type:'constructor' }, { title:' ' }])
    assert.equal(reminderFields({ ...reminder, ...bad }), null);
});

test('custom category survives serialization and can be switched back to a preset', () => {
  const event = { date:'2028-02-29', title:'Bring record book', type:'custom', customLabel:' Lab practical ' };
  assert.equal(categoryLabel(reminderFields(event)), 'Lab practical');
  assert.equal(reminderFields({ ...event, type:'exam' }).customLabel, null);
  assert.equal(reminderFields({ ...event, customLabel:'  ' }), null);
  assert.equal(reminderFields({ ...event, customLabel:'x'.repeat(61) }), null);
});

test('calendar reminder mutations reach the shared MongoDB rate limiter', async () => {
  const { checkOwnerMutationLimit } = await import('../lib/rate-limit.js');
  let calls = 0;
  const db = { collection(name) {
    assert.equal(name, 'rateLimitBuckets');
    return { async findOneAndUpdate() { calls++; return { count:1 }; } };
  } };
  assert.equal((await checkOwnerMutationLimit(db, 'test-owner', 'calendar')).allowed, true);
  assert.equal(calls, 1);
});

test('widget includes adjacent months, overlapping marks and reminders across New Year', async () => {
  const { calendarWidget } = await import('../lib/calendar-widget.js');
  const db = { collection(name) {
    assert.equal(name, 'calendarReminders');
    return {
      aggregate(pipeline) {
        assert.deepEqual(pipeline[0].$match, { ownerId:'one', date:{ $gte:'2026-11-01', $lte:'2027-01-31' } });
        return { toArray:async () => [{ _id:'2026-12-31', types:['exam','study'] }] };
      },
      find(query) {
        assert.deepEqual(query, { ownerId:'one', date:{ $gte:'2026-12-31' } });
        return { sort:() => ({ limit(n) {
          assert.equal(n,3);
          return { toArray:async () => [{ _id:'test', date:'2027-01-01', title:'CN viva', type:'custom', customLabel:'Lab practical' }] };
        } }) };
      },
    };
  } };
  const widget = await calendarWidget(db, 'one', ['2026-12-31'], new Date('2026-12-31T18:29:00Z'));
  assert.equal(widget.nextMidnight,'2026-12-31T18:30:00.000Z');
  assert.deepEqual(widget.months[1].days.at(-1), {date:'2026-12-31', saved:true, types:['exam','study']});
  assert.equal(widget.upcoming[0].daysUntil,1);
  assert.equal(widget.upcoming[0].href,'/calendar?date=2027-01-01');
  assert.equal(widget.upcoming[0].category,'Lab practical');
});

test('calendar distinguishes published holidays from Sundays and preserves overlaps', async () => {
  const { dayObservances } = await import('../lib/calendar-observances.js');
  assert.deepEqual(dayObservances('2026-11-08').map(item => item.name), ['Diwali', 'Naraka Chaturdashi', 'Sunday']);
  assert.equal(dayObservances('2027-03-23')[0].name, 'Holi');
  assert.deepEqual(dayObservances('2028-01-02'), [{ kind:'sunday', name:'Sunday' }]);
  assert.deepEqual(dayObservances('2026-12-07'), []);
});
