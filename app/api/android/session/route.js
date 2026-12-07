import { getDatabase } from '../../../../lib/mongodb.js';
import { tokenFilter, readAndroidProfile } from '../../../../lib/android-session.js';

import { moduleUpdate } from '../../../../lib/android-modules.js';
import { readLimitedBody } from '../../../../lib/read-limited-body.js';
import { ownerMutationFilter } from '../../../../lib/active-owner-mutation.js';

const json = (body, status) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export async function GET(request) {
  const filter = tokenFilter(request.headers.get('authorization'));
  if (!filter) return json({}, 401);
  try {
    const user = await readAndroidProfile(await getDatabase(), filter);
    return user ? json(user, 200) : json({}, 401);
  } catch { return json({}, 503); }
}
export async function DELETE(request) {
  const filter = tokenFilter(request.headers.get('authorization'));
  if (!filter) return json({}, 401);
  try {
    await (await getDatabase()).collection('androidLoginGrants').deleteOne(filter);
    return json({}, 200);
  } catch { return json({}, 503); }
}

export async function PATCH(request) {
  const filter = tokenFilter(request.headers.get('authorization'));
  if (!filter) return json({}, 401);
  let input;
  try { input = JSON.parse(await readLimitedBody(request, 512)); }
  catch (error) { return json({}, error.status || 400); }
  const change = moduleUpdate(input?.id, input?.enabled);
  if (!change) return json({}, 400);
  try {
    const db = await getDatabase();
    const grant = await db.collection('androidLoginGrants').findOne(filter);
    if (!grant) return json({}, 401);
    const result = await db.collection('users').updateOne(
      ownerMutationFilter(grant.owner, { sessionVersion: grant.version }), change);
    if (!result.matchedCount) return json({}, 401);
    const user = await readAndroidProfile(db, filter);
    return user ? json(user, 200) : json({}, 401);
  } catch { return json({}, 503); }
}
