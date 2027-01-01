import test from 'node:test';
import assert from 'node:assert/strict';
import { activityDay, activityModuleForPath, isActivityModule } from '../lib/workspace-activity.js';
import { analyticsRange, summarizeWorkspaceAnalytics } from '../lib/oge-admin-analytics.js';

test('workspace activity uses the India day and tracks only known workspace modules', () => {
  assert.equal(activityDay(new Date('2026-12-09T18:29:59Z')), '2026-12-09');
  assert.equal(activityDay(new Date('2026-12-09T18:30:00Z')), '2026-12-10');
  assert.equal(activityModuleForPath('/notes'), activityModuleForPath('/vault/notes'));
  assert.equal(activityModuleForPath('/ogeadmin'), null);
  assert.equal(activityModuleForPath('/tutorial'), null);
  assert.equal(isActivityModule('constructor'), false);
  assert.equal(analyticsRange('91'), 30);
});

test('admin statistics separate missing history, distinct modules, and mature return days', () => {
  const data = {
    daily: [{ _id: '2026-12-01', active: 2 }, { _id: '2026-12-09', active: 2 }, { _id: '2026-12-10', active: 1 }],
    cohorts: [
      { _id: '2026-11-09', newUsers: 3, onboarded: 1, d1: 0, d7: 0, d30: 1 },
      { _id: '2026-12-08', newUsers: 2, onboarded: 1, d1: 1, d7: 0, d30: 0 },
      { _id: '2026-12-09', newUsers: 1, onboarded: 0, d1: 1, d7: 0, d30: 0 },
    ],
    modules: [{ _id: 'home', users: 3 }, { _id: 'notes', users: 3 }, { _id: 'calendar', users: 1 }],
    totals: [{ active: 3, repeat: 1 }],
  };
  const stats = summarizeWorkspaceAnalytics(data, { today: '2026-12-10', range: 7, trackingSince: '2026-11-08' });
  assert.equal(stats.todayActive, 1);
  assert.equal(stats.trend[0].active, 0);
  assert.equal(stats.newUsers, 3);
  assert.equal(stats.onboarded, 1);
  assert.deepEqual(stats.modules.map(module => module.id), ['notes', 'calendar']);
  assert.deepEqual(stats.retention.map(({ accounts, returned }) => [accounts, returned]), [[2, 1], [0, 0], [3, 1]]);
  const fresh = summarizeWorkspaceAnalytics({ ...data, daily: [], modules: [], totals: [] },
    { today: '2026-12-10', range: 7, trackingSince: null });
  assert.equal(fresh.todayActive, null);
  assert.equal(fresh.newUsers, 3);
  assert.ok(fresh.retention.every(row => row.rate === null));
});
