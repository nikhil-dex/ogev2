import { getDatabase } from '../../../../lib/mongodb.js';
import { readLimitedBody } from '../../../../lib/read-limited-body.js';
import { exchangeGrant } from '../../../../lib/android-session.js';
import { validProof } from '../../../../lib/extension-authorization.js';

export async function POST(request) {
  const headers = { 'Cache-Control': 'no-store' };
  let input;
  try { input = JSON.parse(await readLimitedBody(request, 1024)); }
  catch (error) { return Response.json({}, { status: error.status || 400, headers }); }
  if (!validProof(input?.code) || !validProof(input?.verifier)) return Response.json({}, { status: 400, headers });
  try {
    const token = await exchangeGrant(await getDatabase(), input.code, input.verifier);
    return Response.json(token ? { token } : {}, { status: token ? 200 : 401, headers });
  } catch { return Response.json({}, { status: 503, headers }); }
}
