import { ownerMutationFilter } from './active-owner-mutation.js';
import { activityDay, isActivityModule } from './workspace-activity.js';

export async function recordWorkspaceActivity(db, owner, sessionVersion, module, now = new Date()) {
  if (!isActivityModule(module)) throw new TypeError('Unknown workspace module');
  const day = activityDay(now);
  const oldestDay = activityDay(now, -149);
  const existingDays = { $ifNull: ['$workspaceActivity', []] };
  const todayModules = {
    $reduce: {
      input: existingDays,
      initialValue: [module],
      in: {
        $cond: [
          { $eq: ['$$this.day', day] },
          { $setUnion: ['$$value', '$$this.modules'] },
          '$$value',
        ],
      },
    },
  };
  // A single account-row update deduplicates concurrent visits and leaves no
  // detached telemetry when the account is deleted or recreated.
  await db.collection('users').updateOne({
    ...ownerMutationFilter(owner, { sessionVersion }),
    workspaceActivity: { $not: { $elemMatch: { day, modules: module } } },
  }, [{
    $set: {
      workspaceActivity: {
        $concatArrays: [
          { $filter: { input: existingDays, as: 'row', cond: {
            $and: [{ $gte: ['$$row.day', oldestDay] }, { $ne: ['$$row.day', day] }],
          } } },
          [{ day, modules: todayModules }],
        ],
      },
    },
  }]);
}
