import { auth } from '../../../auth.js';
import { getDatabase } from '../../../lib/mongodb.js';
import { readLimitedBody } from '../../../lib/read-limited-body.js';
import { recordWorkspaceActivity } from '../../../lib/record-workspace-activity.js';
import { isActivityModule } from '../../../lib/workspace-activity.js';

const headers = { 'Cache-Control': 'private, no-store' };

export async function POST(request) {
  const session = await auth();
  if (!session?.user?.id) return new Response(null, { status: 401, headers });

  let payload;
  try {
    payload = JSON.parse(await readLimitedBody(request, 256));
  } catch (error) {
    return new Response(null, { status: error.status === 413 ? 413 : 400, headers });
  }
  if (!isActivityModule(payload?.module)) return new Response(null, { status: 400, headers });

  try {
    await recordWorkspaceActivity(await getDatabase(), session.user.id, session.user.sessionVersion, payload.module);
    return new Response(null, { status: 204, headers });
  } catch (error) {
    console.error('Workspace activity write failed:', error?.name);
    return new Response(null, { status: 503, headers });
  }
}
