import { getDatabase } from '../../../../lib/mongodb.js';
import { readLimitedBody } from '../../../../lib/read-limited-body.js';
import { pluginOAuthConfig, exchangePluginCode } from '../../../../lib/oge-plugin-oauth.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } });
export async function POST(request) {
  const config = pluginOAuthConfig();
  if (!config) return json({ error: 'temporarily_unavailable' }, 503);
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return json({ error: 'invalid_request' }, 400);
  try {
    const params = new URLSearchParams(await readLimitedBody(request, 8192));
    const token = await exchangePluginCode(await getDatabase(), params, config);
    return token ? json(token) : json({ error: 'invalid_grant' }, 400);
  } catch { return json({ error: 'invalid_request' }, 400); }
}
