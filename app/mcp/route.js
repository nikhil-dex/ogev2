import { getDatabase } from '../../lib/mongodb.js';
import { pluginOAuthConfig, authenticatePluginToken } from '../../lib/oge-plugin-oauth.js';
import { executeOgeNoteTool } from '../../lib/oge-plugin-notes.js';
import { handlePluginMcp } from '../../lib/oge-plugin-mcp.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function handle(request) {
  const config = pluginOAuthConfig();
  return handlePluginMcp(request, {
    config,
    authenticate: async (authorization) => authenticatePluginToken(await getDatabase(), authorization, config),
    execute: async (principal, name, args) => executeOgeNoteTool(await getDatabase(), principal, name, args),
  });
}
export const POST = handle;
export const GET = handle;
export const DELETE = handle;
