import { getDatabase } from '../../../../lib/mongodb.js';
import { checkLinkedPassword } from '../../../../lib/linked-password-login.js';
import { passwordGrant } from '../../../../lib/android-session.js';
import { readLimitedBody } from '../../../../lib/read-limited-body.js';

export async function POST(request) {
  const headers = { 'Cache-Control': 'no-store' };
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    return Response.json({}, { status: 415, headers });
  let input;
  try { input = JSON.parse(await readLimitedBody(request, 4096)); }
  catch (error) { return Response.json({}, { status: error.status || 400, headers }); }

  const result = await checkLinkedPassword(input?.email, input?.password);
  if (!result.user) {
    if (result.retryAfter) headers['Retry-After'] = String(result.retryAfter);
    return Response.json({}, { status: result.status, headers });
  }
  try {
    return Response.json({ token: await passwordGrant(await getDatabase(), result.user) }, { headers });
  } catch { return Response.json({}, { status: 503, headers }); }
}
