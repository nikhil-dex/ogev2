import { activityDay, activityDayStart, activityModules, shiftActivityDay } from './workspace-activity.js';

export const analyticsRanges = [7, 30, 90];
const retentionDays = [1, 7, 30];
const zone = 'Asia/Kolkata';
const dateFormat = '%Y-%m-%d';

export function analyticsRange(input) {
  const days = Number(input);
  return analyticsRanges.includes(days) ? days : 30;
}

function returnCountAfter(days) {
  const returnDay = {
    $dateToString: {
      date: { $dateAdd: { startDate: '$created', unit: 'day', amount: days, timezone: zone } },
      format: dateFormat, timezone: zone,
    },
  };
  return { $sum: { $cond: [{ $in: [returnDay, '$visits.day'] }, 1, 0] } };
}

export function workspaceAnalyticsPipeline(start, today) {
  const signupRange = {
    $gte: activityDayStart(shiftActivityDay(start, -Math.max(...retentionDays))),
    $lt: activityDayStart(shiftActivityDay(today, 1)),
  };
  const days = { $gte: start, $lte: today };
  const relevant = { $and: [{ $gte: ['$$visit.day', start] }, { $lte: ['$$visit.day', today] }] };
  return [
    { $match: { $or: [{ 'workspaceActivity.day': days }, { createdAt: signupRange }] } },
    { $project: {
      onboarded: { $eq: ['$onboardingComplete', true] },
      created: { $convert: { input: '$createdAt', to: 'date', onError: null, onNull: null } },
      visits: { $filter: { input: { $ifNull: ['$workspaceActivity', []] }, as: 'visit', cond: relevant } },
    } },
    { $facet: {
      daily: [
        { $unwind: '$visits' },
        { $group: { _id: '$visits.day', active: { $sum: 1 } } },
      ],
      modules: [
        { $project: { modules: { $reduce: {
          input: '$visits', initialValue: [], in: { $setUnion: ['$$value', '$$this.modules'] },
        } } } },
        { $unwind: '$modules' },
        { $group: { _id: '$modules', users: { $sum: 1 } } },
      ],
      totals: [
        { $match: { 'visits.0': { $exists: true } } },
        { $group: { _id: null, active: { $sum: 1 }, repeat: { $sum: { $cond: [{ $gt: [{ $size: '$visits' }, 1] }, 1, 0] } } } },
      ],
      cohorts: [
        { $match: { created: signupRange } },
        { $group: {
          _id: { $dateToString: { date: '$created', format: dateFormat, timezone: zone } },
          newUsers: { $sum: 1 },
          onboarded: { $sum: { $cond: ['$onboarded', 1, 0] } },
          ...Object.fromEntries(retentionDays.map(day => ['d' + day, returnCountAfter(day)])),
        } },
      ],
    } },
  ];
}

export function summarizeWorkspaceAnalytics(rows, { today, range, trackingSince }) {
  const start = shiftActivityDay(today, 1 - range);
  const byDay = new Map(rows.daily.map(item => [item._id, item.active]));
  const periodSignups = rows.cohorts.filter(item => item._id >= start && item._id <= today);
  const signups = new Map(periodSignups.map(item => [item._id, item.newUsers]));
  const trend = Array.from({ length: range }, (_, index) => {
    const day = shiftActivityDay(start, index);
    return { day, active: trackingSince && day >= trackingSince ? byDay.get(day) ?? 0 : null, newUsers: signups.get(day) ?? 0 };
  });
  const retention = retentionDays.map(day => {
    const eligible = rows.cohorts.filter(cohort => {
      if (!trackingSince || cohort._id < trackingSince) return false;
      const returnDay = shiftActivityDay(cohort._id, day);
      return returnDay >= start && returnDay < today;
    });
    const accounts = eligible.reduce((sum, cohort) => sum + cohort.newUsers, 0);
    const returned = eligible.reduce((sum, cohort) => sum + cohort['d' + day], 0);
    return { day, accounts, returned, rate: accounts ? returned / accounts : null };
  });
  const modules = rows.modules.filter(({ _id }) => _id !== 'home' && Object.hasOwn(activityModules, _id))
    .map(({ _id, users }) => ({ id: _id, label: activityModules[_id], users }))
    .sort((a, b) => b.users - a.users || a.label.localeCompare(b.label));

  return {
    trackingSince, trend, retention, modules,
    todayActive: trend.at(-1).active,
    active: rows.totals[0]?.active ?? 0,
    repeat: rows.totals[0]?.repeat ?? 0,
    newUsers: periodSignups.reduce((sum, row) => sum + row.newUsers, 0),
    onboarded: periodSignups.reduce((sum, row) => sum + row.onboarded, 0),
  };
}

export async function getWorkspaceAnalytics(db, range, now = new Date()) {
  const users = db.collection('users');
  const today = activityDay(now);
  const start = activityDay(now, 1 - range);
  const [earliest, rows] = await Promise.all([
    users.findOne({ 'workspaceActivity.day': { $exists: true } }, {
      projection: { 'workspaceActivity.day': 1 },
      sort: { 'workspaceActivity.day': 1 },
      maxTimeMS: 4000,
    }),
    users.aggregate(workspaceAnalyticsPipeline(start, today), { maxTimeMS: 8000 }).toArray(),
  ]);
  const trackingSince = earliest?.workspaceActivity.map(({ day }) => day).sort()[0] ?? null;
  return summarizeWorkspaceAnalytics(rows[0] ?? { daily: [], modules: [], totals: [], cohorts: [] }, { today, range, trackingSince });
}
