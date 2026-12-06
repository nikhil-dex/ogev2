import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('extension shows subject Notes selector, initial five titles and Show more', async () => {
  const content = await read('../extension/content.js');
  const worker = await read('../extension/service-worker.js');
  const proxy = await read('../proxy.js');
  assert.match(content, /id="oge-target-note"/);
  assert.match(content, /Default \(new Note\)/);
  assert.match(content, /data-show-more-notes/);
  assert.match(content, /'GET_NOTES_FOR_SUBJECT'/);
  assert.match(content, /'APPEND_TO_NOTE'/);
  assert.match(content, /Append to ' \+ selected.heading/);
  assert.match(content, /noteMore.hidden = result.hasMore !== true/);
  assert.match(content, /const offset = reset \? 0 : nextNoteOffset/);
  assert.match(content, /request === notePickerRequest/);
  assert.match(worker, /'GET_NOTES_FOR_SUBJECT'/);
  assert.match(worker, /'APPEND_TO_NOTE'/);
  assert.match(worker, /\/api\/extension\/notes/);
  assert.match(proxy, /pathname === '\/api\/extension\/notes'/);
});

test('extension picker route lists only signed token owners subject and appends optimistically', async () => {
  const route = await read('../app/api/extension/notes/route.js');
  assert.match(route, /hashExtensionToken\(token\)/);
  assert.match(route, /extensionTokenExpiresAt: \{ \$gt: new Date\(\) \}/);
  assert.match(route, /ownerId: ctx.owner.googleSub, subjectSlug: subject/);
  assert.match(route, /indexedSubjectNotes\(ctx.db, client, ctx.owner.googleSub, subject, offset, selectedId\)/);
  assert.match(route, /\.sort\(\{ updatedAt: -1, createdAt: -1, _id: 1 \}\)/);
  assert.match(route, /\.skip\(offset\)\.limit\(6\)/);
  assert.match(route, /notes: notes.slice\(0, 5\)/);
  assert.match(route, /answer = previous.answer \+ '\\n\\n' \+ content/);
  assert.match(route, /previous.sha !== version/);
  assert.match(route, /previous.updatedAt/);
  assert.match(route, /withVaultSubjectWrite/);
  assert.match(route, /withActiveOwnerMutation/);
  assert.match(route, /confirmed: true/);
  assert.doesNotMatch(route, /collection\('notes'\)\.insertOne/);
});

test('choosing an existing Note appends, preserves typed text on failure and does not create another', async () => {
  const src = await read('../extension/content.js');
  const from = src.indexOf('  function updateNoteButton() {');
  const to = src.indexOf('  const urlSave = ', from);
  assert.ok(from > 0 && to > from);
  const id = randomUUID();
  const subject = randomUUID();
  let save;
  const calls = [];
  const note = { value: 'Additional learning points' };
  const noteSelect = { value: id };
  const ctx = {
    note, subjectSelect: { value: subject, addEventListener() {} },
    noteSelect, listedNotes: new Map([[id, { id, heading: 'ML P2', version: 'a'.repeat(40) }]]),
    noteSave: { disabled: false, addEventListener: (name, fn) => { if (name === 'click') save = fn; } },
    noteNewCapture: { hidden: true, addEventListener() {} },
    noteOpenSaved: { hidden: true },
    vaultReady: true, pendingSavedUpdate: null, pendingVaultCapture: null,
    lessonDestination: null, lessonLookupBusy: false, lessonLookupFailed: false,
    manualLessonDestination: false, pickerBusy: false,
    lessonContext: {}, timestampControl: { style: {} }, timestampToggle: {}, manualDestination: {}, autoDestination: {},
    chooseManualDestination() {},
    savingCapture: false, lastSavedVaultNoteId: null,
    createCaptureId: randomUUID, loadNotes: async () => {},
    setStatus: (msg) => { ctx.message = msg; },
    send: async (type, payload) => {
      calls.push({ type, payload });
      if (calls.length === 1) throw Error('Connection interrupted');
      return { confirmed: true, id, title: 'ML P2', version: 'b'.repeat(40) };
    },
  };
  vm.runInNewContext(src.slice(from, to), ctx, { timeout: 1500 });
  await save();
  assert.match(ctx.noteSave.textContent, /Append to ML P2/);
  assert.equal(note.value, 'Additional learning points');
  assert.match(ctx.message, /still in the editor/);
  await save();
  assert.equal(note.value, '');
  assert.match(ctx.message, /Appended to/);
  assert.deepEqual(calls.map((c) => c.type), ['APPEND_TO_NOTE', 'APPEND_TO_NOTE']);
  assert.equal(calls[1].payload.version, 'a'.repeat(40));
  assert.equal(calls[1].payload.content, 'Additional learning points');
});

test('a lost Vault response replays the identical request and a stalled tab cannot delay confirmation', async () => {
  const worker = await read('../extension/service-worker.js');
  const requests = [];
  const context = {
    getConnection: async () => ({ origin: 'https://oge.example', token: 'test' }),
    notifyWorkspaceChanged: () => new Promise(() => {}),
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (requests.length === 1) throw new Error('response lost');
      return Response.json({ confirmed: true });
    },
  };
  vm.runInNewContext(worker.slice(worker.indexOf('async function apiRequest('),
    worker.indexOf('function validWebsiteUrl(')), context);
  const body = JSON.stringify({ noteId: randomUUID(), version: 'a'.repeat(40), content: 'one append' });
  const result = await context.apiRequest('/api/extension/notes', { method: 'POST', body });
  assert.equal(result.confirmed, true);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].init, requests[1].init);
  assert.equal(requests[1].init.body, body);
  requests.length = 0;
  await assert.rejects(context.apiRequest('/api/extension/quick-note', { method: 'POST', body }));
  assert.equal(requests.length, 1);
});

test('Vault append confirms a lost commit response and detects conflicting edits on replay', async () => {
  const route = await read('../app/api/extension/notes/route.js');
  const subject = randomUUID();
  const id = randomUUID();
  const original = { id, subjectId: subject, heading: 'ML', answer: 'Original', sha: 'a'.repeat(40) };
  let current = original, writes = 0;
  const context = {
    Response,
    UUID: /^[a-f0-9-]{36}$/, SHA: /^[a-f0-9]{40}$/,
    json: (data, status = 200) => Response.json(data, { status }),
    readLimitedBody: req => req.text(),
    ownerFor: async () => ({ owner: { googleSub: 'owner' } }),
    checkRateLimit: async () => ({ allowed: true }),
    subjectFor: async () => ({ name: 'AI' }), vaultCaptureAvailable: () => true,
    getVaultNoteClient: async () => ({}),
    readVaultNote: async () => current,
    readVaultNoteBlob: async (_client, noteId, version) => {
      assert.equal(noteId, id);
      assert.equal(version, original.sha);
      return original;
    },
    withVaultSubjectWrite: async (_db, _owner, _subject, work) => work(),
    VaultSubjectLockedError: class extends Error {},
    saveVaultNote: async (_client, note) => {
      writes++;
      current = { ...original, ...note, sha: 'b'.repeat(40) };
      throw Error('GitHub response lost after branch update');
    },
  };
  vm.runInNewContext(route.slice(route.indexOf('export async function POST')).replace('export ', ''), context);
  const send = () => context.POST(new Request('https://oge.example/api/extension/notes', {
    method: 'POST', body: JSON.stringify({ noteId: id, version: original.sha, subjectSlug: subject, content: 'Extra' }),
  }));
  for (let i = 0; i < 2; i++) {
    const response = await send();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).version, current.sha);
  }
  assert.equal(current.answer, 'Original\n\nExtra');
  current = { ...current, answer: 'Independently edited\n\nExtra' };
  assert.equal((await send()).status, 409);
  assert.equal(writes, 1);
});

test('the worker serves recent titles locally and isolates each extension connection', async () => {
  const source = await read('../extension/service-worker.js');
  const start = source.indexOf("  if (message.type === 'GET_NOTES_FOR_SUBJECT')");
  const end = source.indexOf("  if (message.type === 'APPEND_TO_NOTE')", start);
  const stored = {};
  let calls = 0, token = 'one';
  const page = { notes: [{ id: randomUUID(), heading: 'ML', version: 'a'.repeat(40) }], hasMore: true };
  const ctx = { crypto, TextEncoder,
    getConnection: async () => ({ origin: 'https://oge.example', token }),
    apiRequest: async () => { calls++; return page; },
    chrome: { storage: { session: {
      get: async key => ({ [key]: stored[key] }),
      set: async data => Object.assign(stored, data),
    } } },
  };
  const picker = vm.runInNewContext('(async message => {' + source.slice(start, end) + '})', ctx);
  const request = { type: 'GET_NOTES_FOR_SUBJECT', subjectSlug: randomUUID(), offset: 0 };
  await picker(request);
  assert.equal((await picker({ ...request, cachedOnly: true })).notes[0].heading, 'ML');
  token = 'two';
  assert.equal((await picker({ ...request, cachedOnly: true })).notes.length, 0);
  assert.equal(calls, 1);
});
