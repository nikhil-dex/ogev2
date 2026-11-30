import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePluginMcp } from '../lib/oge-plugin-mcp.js';
import { VaultGitHubError } from '../lib/oge-vault-github.js';

const config = { origin: 'https://oge.example.com', resource: 'https://oge.example.com/mcp' };
function request(method, params = {}, extra = {}, id = 0) {
  return new Request(config.resource, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...extra }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
}
const never = async () => { throw Error('Unexpected access'); };
const call = (req, overrides = {}) => handlePluginMcp(req, { config, authenticate: never, execute: never, reportError: () => {}, ...overrides });

test('MCP disabled by default; initialize and discovery reveal only static schemas', async () => {
  assert.equal((await call(request('initialize'), { config: null })).status, 404);
  const result = await (await call(request('initialize', { protocolVersion: '2025-06-18' }))).json();
  assert.equal(result.id, 0);
  assert.equal(result.result.protocolVersion, '2025-06-18');
  const tools = await (await call(request('tools/list'))).json();
  assert.equal(tools.result.tools.length, 8);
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
test('Origin validation rejects empty, opaque and lookalike origins before authorization', async () => {
  let authentications = 0, executions = 0;
  const options = {
    authenticate: async () => { authentications++; return { scopes: ['notes:read'] }; },
    execute: async () => { executions++; return { subjects: [] }; },
  };
  for (const Origin of ['', 'null', 'https://chatgpt.com.evil.example', 'https://chatgpt.com/', 'http://chatgpt.com']) {
    const response = await call(request('tools/call', { name: 'list_subjects' }, { Origin, Authorization: 'Bearer test' }), options);
    assert.equal(response.status, 403);
  }
  assert.equal(authentications, 0);
  assert.equal(executions, 0);
  for (const extra of [{}, { Origin: config.origin }, { Origin: 'https://chatgpt.com' }]) {
    assert.equal((await call(request('tools/call', { name: 'list_subjects' }, { ...extra, Authorization: 'Bearer test' }), options)).status, 200);
  }
  assert.equal(authentications, 3);
  assert.equal(executions, 3);
});
test('read-only grants reject every Notes mutation before executing it', async () => {
  let executions = 0;
  for (const [name, args] of [
    ['create_note', { subjectSlug: 'subject', heading: 'New', answer: 'Body' }],
    ['update_note', { id: 'note', version: 'current', heading: 'New', answer: 'Body' }],
    ['delete_note', { id: 'note', version: 'current', confirmed: true }],
  ]) {
    const response = await call(request('tools/call', { name, arguments: args }, { Authorization: 'Bearer read-only' }), {
      authenticate: async () => ({ scopes: ['notes:read'] }),
      execute: async () => { executions++; return {}; },
    });
    const body = await response.json();
    assert.equal(body.result.isError, true);
    assert.match(body.result._meta['mcp/www_authenticate'][0], /error="insufficient_scope"/);
    assert.match(body.result._meta['mcp/www_authenticate'][0], /scope="notes:write"/);
    assert.equal(body.result.structuredContent, undefined);
  }
  assert.equal(executions, 0);
});
test('URL credentials do not substitute for the required Authorization header', async () => {
  let authentications = 0, executions = 0;
  const original = request('tools/call', { name: 'list_subjects' });
  const response = await call(new Request(config.resource + '?access_token=private-token', original), {
    authenticate: async () => { authentications++; return { scopes: ['notes:read'] }; },
    execute: async () => { executions++; return { subjects: [] }; },
  });
  const body = await response.json();
  assert.equal(body.result.isError, true);
  assert.match(body.result._meta['mcp/www_authenticate'][0], /invalid_token/);
  assert.equal(body.result.structuredContent, undefined);
  assert.equal(authentications, 0);
  assert.equal(executions, 0);
  assert.doesNotMatch(JSON.stringify(body), /private-token/);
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

const diagnosticIdKey = 'ogenotes/diagnostic_id';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

test('MCP default diagnostics correlate failures without logging private request or error data', async (t) => {
  const logged = [];
  t.mock.method(console, 'error', (...args) => { logged.push(args); });
  const sensitive = [
    'private-heading', 'private-answer', 'private-note-id', 'private-revision',
    'private-owner', 'private-grant', 'private-bearer', 'private-request-id',
    'private-message', 'private-error-name', 'private-error-code', 'private-status',
    'private-stack', 'private-cause-name', 'private-cause-code', 'private-cause-body',
  ];
  const failure = Object.assign(new Error('private-message'), {
    name: 'private-error-name', code: 'private-error-code', status: 'private-status',
    stack: 'private-stack', headers: { Authorization: 'private-bearer' },
    cause: { name: 'private-cause-name', code: 'private-cause-code', message: 'private-cause-body' },
    toJSON() { throw new Error('The raw error must never be serialized'); },
  });
  failure.cause.cause = failure;
  let executions = 0;
  const response = await call(request('tools/call', {
    name: 'update_note', arguments: {
      id: 'private-note-id', version: 'private-revision', heading: 'private-heading', answer: 'private-answer',
    },
  }, { Authorization: 'Bearer private-bearer', 'X-Request-Id': 'private-request-id' }, 'private-request-id'), {
    reportError: undefined,
    authenticate: async () => ({ ownerId: 'private-owner', grantHash: 'private-grant', scopes: ['notes:write'] }),
    execute: async () => { executions++; throw failure; },
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.id, 'private-request-id');
  assert.equal(body.result.isError, true);
  const diagnosticId = body.result._meta[diagnosticIdKey];
  assert.match(diagnosticId, uuid);
  assert.equal(executions, 1);
  assert.equal(logged.length, 1);
  assert.equal(logged[0].length, 1);
  const record = JSON.parse(logged[0][0]);
  assert.deepEqual(record, {
    event: 'ogenotes.mcp.failure', diagnosticId, operation: 'update_note', phase: 'execute',
    errorName: 'UnknownError', errorCode: null, status: null,
    errorCategory: 'unknown', causeCategory: 'unknown',
  });
  for (const value of sensitive) {
    assert.equal(logged[0][0].includes(value), false, 'Private data appeared in server diagnostics');
    assert.equal(JSON.stringify(body.result).includes(value), false, 'Private data appeared in the tool error');
  }
});

test('MCP diagnostics retain only known provider and database failure categories', async () => {
  const providerFailure = new VaultGitHubError('private-provider-message', 429);
  providerFailure.cause = Object.assign(new Error('private-timeout-message'), { code: 'ETIMEDOUT' });
  const databaseFailure = Object.assign(new Error('private-database-message'), {
    name: 'MongoServerError', code: 112, status: 599,
    cause: Object.assign(new Error('private-hostname'), { code: 'ENOTFOUND' }),
  });
  for (const [failure, expected] of [
    [providerFailure, { errorName: 'VaultGitHubError', errorCode: null, status: 429, errorCategory: 'provider_rate_limit', causeCategory: 'timeout' }],
    [databaseFailure, { errorName: 'MongoServerError', errorCode: 112, status: null, errorCategory: 'database', causeCategory: 'network' }],
  ]) {
    const records = [];
    const response = await call(request('tools/call', { name: 'get_note', arguments: { id: 'note' } }, { Authorization: 'Bearer test' }), {
      authenticate: async () => ({ scopes: ['notes:read'] }),
      execute: async () => { throw failure; },
      reportError: (record) => { records.push(record); },
    });
    const body = await response.json();
    assert.equal(records.length, 1);
    const { event, diagnosticId, operation, phase, ...errorFields } = records[0];
    assert.equal(event, 'ogenotes.mcp.failure');
    assert.equal(operation, 'get_note');
    assert.equal(phase, 'execute');
    assert.equal(diagnosticId, body.result._meta[diagnosticIdKey]);
    assert.deepEqual(errorFields, expected);
    assert.doesNotMatch(JSON.stringify(records), /private-/);
    assert.doesNotMatch(JSON.stringify(body.result), /private-/);
  }
});

test('MCP authentication failure has separate diagnostics and never starts execution', async () => {
  const records = [];
  let executions = 0;
  const response = await call(request('tools/call', { name: 'list_subjects' }, { Authorization: 'Bearer private-token' }), {
    authenticate: async () => { throw Object.assign(new Error('private-database-details'), { name: 'MongoServerSelectionError' }); },
    execute: async () => { executions++; },
    reportError: (record) => { records.push(record); },
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.result.content[0].text, 'Oge authorization is temporarily unavailable. No note operation was started.');
  assert.equal(executions, 0);
  assert.equal(records.length, 1);
  assert.equal(records[0].phase, 'authenticate');
  assert.equal(records[0].operation, 'list_subjects');
  assert.equal(records[0].errorCategory, 'database');
  assert.equal(records[0].diagnosticId, body.result._meta[diagnosticIdKey]);
  assert.doesNotMatch(JSON.stringify(records), /private-/);
});

test('MCP logger failures and pending reporters do not alter outcomes or retry writes', async () => {
  const ids = new Set();
  let executions = 0, reports = 0;
  for (const reportError of [
    () => { reports++; throw new Error('logger failed'); },
    async () => { reports++; throw new Error('async logger failed'); },
    () => { reports++; return new Promise(() => {}); },
  ]) {
    const response = await call(request('tools/call', {
      name: 'delete_note', arguments: { id: 'note', version: 'current', confirmed: true },
    }, { Authorization: 'Bearer test' }, 'same-rpc-id'), {
      authenticate: async () => ({ scopes: ['notes:write'] }),
      execute: async () => { executions++; throw new Error('provider failed'); },
      reportError,
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.id, 'same-rpc-id');
    assert.equal(body.result.isError, true);
    assert.equal(body.result.content[0].text, 'Oge could not confirm this operation. For a write, read the note or list the subject before retrying.');
    const diagnosticId = body.result._meta[diagnosticIdKey];
    assert.match(diagnosticId, uuid);
    ids.add(diagnosticId);
  }
  assert.equal(executions, 3);
  assert.equal(reports, 3);
  assert.equal(ids.size, 3, 'Correlations must not be derived from the caller-controlled request ID');
});

test('MCP safe domain errors preserve their text while diagnostics omit that text', async () => {
  const records = [];
  const safeMessage = 'Note changed. Read the latest version first.';
  const body = await (await call(request('tools/call', {
    name: 'update_note', arguments: { id: 'note', version: 'stale', heading: 'Title', answer: 'Body' },
  }, { Authorization: 'Bearer test' }), {
    authenticate: async () => ({ scopes: ['notes:write'] }),
    execute: async () => { throw Object.assign(new Error(safeMessage), { name: 'OgePluginError' }); },
    reportError: (record) => { records.push(record); },
  })).json();
  assert.equal(body.result.content[0].text, safeMessage);
  assert.equal(records[0].errorCategory, 'domain');
  assert.equal(JSON.stringify(records).includes(safeMessage), false);
});

test('MCP success, discovery, validation and OAuth challenges do not produce failure logs', async () => {
  const records = [];
  const options = { reportError: (record) => { records.push(record); } };
  await call(request('tools/list'), options);
  await call(request('tools/call', { name: 'private-unknown-operation' }), options);
  const unlinked = await (await call(request('tools/call', { name: 'list_subjects' }), options)).json();
  assert.match(unlinked.result._meta['mcp/www_authenticate'][0], /invalid_token/);
  assert.equal(unlinked.result._meta[diagnosticIdKey], undefined);
  const invalid = await call(request('tools/call', { name: 'list_subjects' }, { Authorization: 'Bearer expired' }), {
    ...options, authenticate: async () => null,
  });
  assert.equal(invalid.status, 401);
  const denied = await (await call(request('tools/call', { name: 'list_subjects' }, { Authorization: 'Bearer test' }), {
    ...options, authenticate: async () => ({ scopes: ['notes:write'] }),
  })).json();
  assert.match(denied.result._meta['mcp/www_authenticate'][0], /insufficient_scope/);
  const success = await (await call(request('tools/call', { name: 'list_subjects' }, { Authorization: 'Bearer test' }), {
    ...options, authenticate: async () => ({ scopes: ['notes:read'] }), execute: async () => ({ subjects: [] }),
  })).json();
  assert.deepEqual(success.result.structuredContent, { subjects: [] });
  assert.deepEqual(records, []);
});

test('MCP negotiates JSON media ranges rather than matching substrings', async () => {
  for (const Accept of ['APPLICATION/JSON', 'application/json, text/event-stream', 'application/*', '*/*', 'text/event-stream, application/json;q=0.5']) {
    assert.equal((await call(request('tools/list', {}, { Accept }))).status, 200, Accept);
  }
  for (const Accept of ['', 'text/event-stream', 'application/jsonx', 'application/json;q=0', 'application/json;q=0, */*', 'application/*;q=0, */*', 'text/plain;note="ignored, application/json, ignored"']) {
    assert.equal((await call(request('tools/list', {}, { Accept }))).status, 406, Accept);
  }
});
test('MCP accepts UTF-8 JSON content types and rejects unsupported or malformed media types', async () => {
  for (const type of ['application/json', 'Application/JSON; charset=UTF-8', 'application/json; charset="utf-8"']) {
    assert.equal((await call(request('tools/list', {}, { 'Content-Type': type }))).status, 200, type);
  }
  for (const type of ['application/jsonx', 'application/json; charset=latin1', 'application/json; broken', 'application/json, text/plain']) {
    assert.equal((await call(request('tools/list', {}, { 'Content-Type': type }))).status, 415, type);
  }
  assert.equal((await call(request('tools/list', {}, { 'MCP-Protocol-Version': '' }))).status, 400);
});
test('MCP rejects non-object params and explicit null arguments before authentication', async () => {
  let accessed = 0;
  const options = { authenticate: async () => { accessed++; return { scopes: ['notes:read'] }; }, execute: async () => { accessed++; return {}; } };
  for (const params of [null, false, 0, '', [], 'invalid']) {
    const body = await (await call(request('tools/call', params, { Authorization: 'Bearer test' }), options)).json();
    assert.equal(body.error.code, -32602);
  }
  for (const args of [null, false, 0, '', [], 'invalid']) {
    const body = await (await call(request('tools/call', { name: 'list_subjects', arguments: args }, { Authorization: 'Bearer test' }), options)).json();
    assert.equal(body.error.code, -32602);
  }
  assert.equal(accessed, 0);
  const missingArgs = await call(request('tools/call', { name: 'list_subjects' }, { Authorization: 'Bearer test' }), options);
  assert.equal((await missingArgs.json()).result.isError, undefined);
  assert.equal(accessed, 2);
});
test('MCP validates notifications without invoking any tools', async () => {
  const req = params => new Request(config.resource, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params }) });
  assert.equal((await call(req({}))).status, 202);
  assert.equal((await call(req(null))).status, 400);
  const emptyMethod = await (await call(request('  '))).json();
  assert.equal(emptyMethod.error.code, -32600);
});

test('existing Notes-write grants cannot create subjects', async () => {
  let executions = 0;
  const response = await call(request('tools/call', { name: 'create_subject', arguments: { name: 'Review' } }, { Authorization: 'Bearer existing' }), {
    authenticate: async () => ({ scopes: ['notes:read', 'notes:write'] }),
    execute: async () => { executions++; },
  });
  const body = await response.json();
  assert.equal(body.result.isError, true);
  assert.match(body.result._meta['mcp/www_authenticate'][0], /scope="subjects:write"/);
  assert.equal(executions, 0);
});

test('subject creation consent cannot authorize deletion', async () => {
  let executed = false;
  const response = await call(request('tools/call', { name: 'delete_subject', arguments: {
    subjectSlug: 'subject', name: 'Review', confirmed: true,
  } }, { Authorization: 'Bearer test' }), {
    authenticate: async () => ({ scopes: ['notes:read', 'notes:write', 'subjects:write'] }),
    execute: async () => { executed = true; },
  });
  const body = await response.json();
  assert.equal(body.result.isError, true);
  assert.match(body.result._meta['mcp/www_authenticate'][0], /scope="subjects:delete"/);
  assert.equal(executed, false);
});
