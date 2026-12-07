import { getDatabase } from '../../../../lib/mongodb.js';
import { tokenFilter, readAndroidProfile } from '../../../../lib/android-session.js';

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
