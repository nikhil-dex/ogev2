#!/usr/bin/env node
import assert from 'node:assert/strict';

// Non-mutating public HTTP probe: never sends a token or reads user notes.
const raw = process.argv[2];
const disabled = process.argv[3] === '--disabled';
if (!raw) throw new Error('Usage: node scripts/check-chatgpt-plugin.mjs https://your-oge-origin [--disabled]');
const origin = new URL(raw);
if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== '/') throw new Error('Specify the canonical HTTPS Oge origin.');
const resource = origin.origin + '/mcp';
async function fetchPath(path, options = {}) {
  return fetch(origin.origin + path, { ...options, redirect: 'manual', signal: AbortSignal.timeout(15000) });
}
async function rpc(method, params = {}) {
  return fetchPath('/mcp', { method: 'POST', headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
}
const metadata = await fetchPath('/.well-known/oauth-protected-resource/mcp');
const authorization = await fetchPath('/.well-known/oauth-authorization-server');
const initialized = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'oge-public-smoke', version: '1' } });
if (disabled) {
  for (const response of [metadata, authorization, initialized]) assert.equal(response.status, 404, 'Disabled plugin must not expose discovery or MCP');
  console.log('PASS: plugin is disabled; metadata and MCP return 404.');
} else {
  for (const response of [metadata, authorization, initialized]) assert.equal(response.status, 200);
  const meta = await metadata.json(), auth = await authorization.json(), init = await initialized.json();
  assert.equal(meta.resource, resource);
  assert.deepEqual(meta.authorization_servers, [origin.origin]);
  assert.equal(auth.issuer, origin.origin);
  assert.equal(auth.authorization_endpoint, origin.origin + '/chatgpt/authorize');
  assert.equal(auth.token_endpoint, origin.origin + '/api/chatgpt/token');
  assert.ok(auth.code_challenge_methods_supported.includes('S256'));
  assert.ok(auth.authorization_response_iss_parameter_supported);
  assert.equal(init.result.serverInfo.name, 'oge-notes');
  const discovered = await rpc('tools/list');
  assert.equal(discovered.status, 200);
  const tools = (await discovered.json()).result.tools;
  assert.deepEqual(tools.map(t => t.name).sort(), ['list_subjects','list_notes','get_note','create_note','update_note','delete_note'].sort());
  assert.ok(tools.every(t => t.securitySchemes.some(s => s.type === 'oauth2')));
  const unlinked = await rpc('tools/call', { name: 'list_subjects', arguments: {} });
  assert.equal(unlinked.status, 200);
  const result = (await unlinked.json()).result;
  assert.equal(result.isError, true);
  assert.ok(result._meta['mcp/www_authenticate'][0].includes('error_description='));
  assert.equal(result.structuredContent, undefined);
  console.log('PASS: OAuth discovery, MCP handshake, six schemas, and anonymous account-linking challenge.');
  console.log('Live authorization, CRUD and ChatGPT compatibility still require a disposable-account test.');
}
