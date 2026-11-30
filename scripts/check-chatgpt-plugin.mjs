#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// Non-mutating public HTTP probe: never sends a token or reads user notes.
const raw = process.argv[2];
const disabled = process.argv.slice(3).includes('--disabled');
const useCurl = process.argv.slice(3).includes('--curl');
if (!raw || process.argv.slice(3).some(arg => !['--disabled', '--curl'].includes(arg))) throw new Error('Usage: node scripts/check-chatgpt-plugin.mjs https://your-oge-origin [--disabled] [--curl]');
const origin = new URL(raw);
if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== '/') throw new Error('Specify the canonical HTTPS Oge origin.');
const resource = origin.origin + '/mcp';
async function fetchPath(path, options = {}) {
  if (useCurl) {
    // Optional real-HTTP transport for environments where curl is configured
    // for the required proxy. Only this anonymous public probe uses it.
    const args = ['--silent', '--show-error', '--max-time', '25', '--request', options.method || 'GET'];
    for (const [key, value] of Object.entries(options.headers || {})) args.push('--header', value === '' ? key + ';' : key + ': ' + value);
    if (options.body !== undefined) args.push('--data-binary', options.body);
    args.push('--write-out', '\n%{http_code}', origin.origin + path);
    const { stdout } = await promisify(execFile)('curl', args, { maxBuffer: 2 * 1024 * 1024 });
    const marker = stdout.lastIndexOf('\n');
    const status = Number(stdout.slice(marker + 1));
    assert.ok(status >= 200 && status <= 599, 'curl must return an HTTP response');
    return new Response(stdout.slice(0, marker), { status });
  }
  return fetch(origin.origin + path, { ...options, redirect: 'manual', signal: AbortSignal.timeout(15000) });
}
async function rpc(method, params = {}, extraHeaders = {}) {
  return fetchPath('/mcp', { method: 'POST', headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', ...extraHeaders }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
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
  assert.ok(auth.scopes_supported.includes('subjects:write'));
  assert.ok(auth.scopes_supported.includes('subjects:delete'));
  assert.equal(init.result.serverInfo.name, 'oge-notes');
  const discovered = await rpc('tools/list');
  assert.equal(discovered.status, 200);
  const tools = (await discovered.json()).result.tools;
  assert.deepEqual(tools.map(t => t.name).sort(), ['list_subjects','list_notes','get_note','create_note','update_note','delete_note','create_subject','delete_subject'].sort());
  assert.ok(tools.every(t => t.securitySchemes.some(s => s.type === 'oauth2')));
  const unlinked = await rpc('tools/call', { name: 'list_subjects', arguments: {} });
  assert.equal(unlinked.status, 200);
  const result = (await unlinked.json()).result;
  assert.equal(result.isError, true);
  assert.ok(result._meta['mcp/www_authenticate'][0].includes('error_description='));
  assert.equal(result.structuredContent, undefined);
  for (const originValue of ['', 'null', 'https://not-oge.invalid']) {
    const blocked = await rpc('tools/list', {}, { Origin: originValue });
    assert.equal(blocked.status, 403, 'Invalid Origin must fail before tool discovery');
  }
  const invalidToken = await rpc('tools/call', { name: 'list_subjects', arguments: {} }, {
    Authorization: 'Bearer ogep_' + 'A'.repeat(43),
  });
  assert.equal(invalidToken.status, 401, 'A synthetic invalid credential must not authorize a Notes call');
  const denied = (await invalidToken.json()).result;
  assert.equal(denied.isError, true);
  assert.equal(denied.structuredContent, undefined);
  assert.ok(denied._meta['mcp/www_authenticate'][0].includes('invalid_token'));
  console.log('PASS: OAuth discovery, MCP handshake, eight schemas, anonymous linking, invalid-Origin rejection and invalid-token denial.');
  console.log('This anonymous probe does not verify live authorization, note writes or host confirmation.');
}
