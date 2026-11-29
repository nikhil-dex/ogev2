import { pluginOAuthConfig, resourceMetadata } from '../../../../lib/oge-plugin-oauth.js';
export const dynamic = 'force-dynamic';
export function GET() {
  const config = pluginOAuthConfig();
  return config ? Response.json(resourceMetadata(config), { headers: { 'Cache-Control': 'no-store' } }) : new Response(null, { status: 404 });
}
