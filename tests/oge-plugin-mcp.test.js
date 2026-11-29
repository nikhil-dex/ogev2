import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePluginMcp } from '../lib/oge-plugin-mcp.js';

const config = { origin: 'https://oge.example.com', resource: 'https://oge.example.com/mcp' };
function request(method, params = {}, extra = {}, id = 0) {
  return new Request(config.resource, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...extra }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
}
const never = async () => { throw Error('Unexpected access'); };
const call = (req, overrides = {}) => handlePluginMcp(req, { config, authenticate: never, execute: never, ...overrides });

test('MCP disabled by default; initialize and discovery reveal only static schemas', async () => {
  assert.equal((await call(request('initialize'), { config: null })).status, 404);
  const result = await (await call(request('initialize', { protocolVersion: '2025-06-18' }))).json();
  assert.equal(result.id, 0);
  assert.equal(result.result.protocolVersion, '2025-06-18');
  const tools = await (await call(request('tools/list'))).json();
  assert.equal(tools.result.tools.length, 6);
  assert.ok(tools.result.tools.every(t => t.securitySchemes[0].type === 'oauth2'));
});
test('unauthorized calls and incorrect scopes cannot execute Notes tools', async () => {
  const response = await call(request('tools/call', { name: 'get_note', arguments: { id: 'note' } }, { Authorization: 'Bearer expired' }), { authenticate: async () => null });
  assert.equal(response.status, 401);
  assert.match(response.headers.get('WWW-Authenticate'), /oauth-protected-resource\/mcp/);
  const result = await (await call(request('tools/call', { name: 'delete_note', arguments: { id: 'note', version: 'v', confirmed: true } }, { Authorization: 'Bearer read-only' }), { authenticate: async () => ({ scopes: ['notes:read'] }) })).json();
  assert.equal(result.result.isError, true);
  assert.match(result.result._meta['mcp/www_authenticate'][0], /insufficient_scope/);
});
test('valid call uses verified principal, never account information from request arguments', async () => {
  const principal = { ownerId: 'owner', scopes: ['notes:read'] };
  const result = await (await call(request('tools/call', { name: 'get_note', arguments: { id: 'note' } }, { Authorization: 'Bearer test' }), {
    authenticate: async header => { assert.equal(header, 'Bearer test'); return principal; },
    execute: async (p, name, args) => { assert.equal(p, principal); assert.equal(name, 'get_note'); assert.deepEqual(args, { id: 'note' }); return { heading: 'Example' }; }
  })).json();
  assert.deepEqual(result.result.structuredContent, { heading: 'Example' });
  const rejected = await (await call(request('tools/call', { name: 'get_note', arguments: { id: 'note', ownerId: 'other' } }))).json();
  assert.equal(rejected.error.code, -32602);
});
test('invalid origins, unsupported versions, and oversized requests fail safely', async () => {
  assert.equal((await call(request('tools/list', {}, { Origin: 'https://evil.example' }))).status, 403);
  assert.equal((await call(request('tools/list', {}, { 'MCP-Protocol-Version': 'unsupported' }))).status, 400);
  assert.equal((await call(request('tools/list', {}, { 'Content-Length': '200000' }))).status, 413);
  assert.equal((await call(new Request(config.resource))).status, 405);
});
test('provider errors never disclose internals', async () => {
  const result = await (await call(request('tools/call', { name: 'get_note', arguments: { id: 'note' } }, { Authorization: 'Bearer test' }), { authenticate: async () => ({ scopes: ['notes:read'] }), execute: async () => { throw Error('private-provider-error'); } })).json();
  assert.equal(result.result.isError, true);
  assert.doesNotMatch(JSON.stringify(result), /private-provider-error/);
});


test('unlinked ChatGPT receives a tool-level OAuth challenge without database access', async () => {
  const response = await call(request('tools/call', { name: 'list_subjects' }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.result.isError, true);
  const challenge = result.result._meta['mcp/www_authenticate'][0];
  assert.match(challenge, /resource_metadata=/);
  assert.match(challenge, /error_description=/);
  assert.match(challenge, /scope="notes:read"/);
});
