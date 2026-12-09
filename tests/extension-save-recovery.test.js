import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';

test('lost append response can be recovered after reload with the original destination and operation ID', async () => {
  const code = await readFile(new URL('../extension/note-save-worker.js', import.meta.url), 'utf8');
  const items = {};
  const store = { get: async key => ({ [key]: structuredClone(items[key]) }),
    set: async patch => Object.assign(items, structuredClone(patch)), remove: async key => { delete items[key]; } };
  const sender = { tab: { id: 3, url: 'https://example.org/study' } };
  let operation, writes = 0, calls = 0;
  function worker(token) {
    const ctx = { crypto: webcrypto, URL, TextEncoder,
      navigator: { locks: { request: async (_key, fn) => fn() } }, chrome: { storage: { session: store } },
      getConnection: async () => ({ origin: 'https://oge.example', token }),
      handleAction: async msg => {
        calls++;
        if (!operation) { operation = msg.operationId; writes++; throw Error('Response lost'); }
        assert.equal(msg.operationId, operation);
        assert.equal(msg.version, 'original revision');
        assert.equal(msg.noteId, 'original note');
        return { confirmed: true, title: 'Study', version: 'new revision' };
      },
    };
    vm.runInNewContext(code, ctx);
    return (msg, source = sender) => ctx.withNoteJournal(msg, source);
  }
  await assert.rejects(worker('user-a')({ type: 'APPEND_TO_NOTE', content: 'One paragraph', noteId: 'original note', version: 'original revision' }), /lost/);
  assert.equal((await worker('user-b')({ type: 'PENDING_NOTE_SAVE' })).operationId, undefined);
  const reload = worker('user-a');
  assert.equal((await reload({ type: 'PENDING_NOTE_SAVE' }, { tab: { id: 3, url: 'https://different.example' } })).operationId, undefined);
  const pending = await reload({ type: 'PENDING_NOTE_SAVE' });
  assert.equal(pending.content, 'One paragraph');
  await assert.rejects(reload({ type: 'CREATE_VAULT_NOTE', content: 'Different intent' }), /previous save/);
  const retry = { type: 'RETRY_NOTE_SAVE', operationId: pending.operationId };
  assert.equal((await reload(retry)).confirmed, true);
  assert.equal((await worker('user-a')(retry)).confirmed, true);
  assert.equal(writes, 1);
  assert.equal(calls, 2);
  await reload({ type: 'CLEAR_NOTE_SAVE', operationId: pending.operationId });
  assert.equal((await reload({ type: 'PENDING_NOTE_SAVE' })).operationId, undefined);
});

test('Notes displays a confirmed save before a slow list refresh and keeps it after a refresh error', async () => {
  const source = await readFile(new URL('../app/notes/page.js', import.meta.url), 'utf8');
  const fn = source.slice(source.indexOf('  function showConfirmedNote('), source.indexOf('  async function saveNote('));
  const saved = { id: 'saved', heading: 'Current', answer: 'Confirmed' };
  let rows = [{ ...saved, answer: 'Old' }];
  let rejectRefresh;
  const refresh = new Promise((_resolve, reject) => { rejectRefresh = reject; });
  const ctx = {
    listReadEpoch: { current: 0 }, expandedLibrary: { current: true }, vaultMode: false,
    setNextNotesCursor() {}, setNotes: update => { rows = update(rows); },
    refreshLibrary: () => refresh,
  };
  vm.runInNewContext(fn, ctx);
  ctx.showConfirmedNote(saved);
  assert.equal(rows.length, 1);
  assert.equal(rows[0], saved);
  rejectRefresh(Error('Offline'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rows[0], saved);
});

const notesPath = '/api/vault/notes-main?paged=true&limit=20&order=created-desc';
const subject = '00000000-0000-4000-8000-000000000002';

async function initialNotesRequests({ scopedCreationOrder, search }) {
  const source = await readFile(new URL('../app/notes/page.js', import.meta.url), 'utf8');
  const requests = [];
  const snippet = source.slice(source.indexOf('      const readSubjects ='), source.indexOf('      const noteList ='));
  const work = vm.runInNewContext('(async () => {' + snippet + '\nreturn listPath;})()', {
    sessionFetch: path => new Promise(resolve => requests.push({ path, resolve })),
    responseJson: async res => res.json(),
    unscopedNotesPath: notesPath, notesApi: '/api/vault/notes-main', useStale: false,
    hasDirectLink: false, preferredSubject: '', recentIds: [], epoch: 1, listReadEpoch: { current: 1 },
    scopedCreationOrder, window: { location: { search } }, URLSearchParams,
    readSessionViewState: () => undefined,
    isVaultNoteId: id => id === subject,
    selectSubject: list => list[0]?.slug,
  });
  return { requests, work };
}

test('initial subjects and known subject notes requests start together', async () => {
  const { requests, work } = await initialNotesRequests({ scopedCreationOrder: true, search: '?subject=' + subject });
  assert.deepEqual(requests.map(r => r.path), ['/api/subjects', notesPath + '&subject=' + subject]);
  requests[0].resolve(Response.json([{ slug: subject }]));
  requests[1].resolve(Response.json({ notes: [] }));
  assert.equal(await work, notesPath + '&subject=' + subject);
});

test('initial library chooses a subject before loading its first page on a fresh visit', async () => {
  const { requests, work } = await initialNotesRequests({ scopedCreationOrder: true, search: '' });
  assert.deepEqual(requests.map(r => r.path), ['/api/subjects']);
  requests[0].resolve(Response.json([{ slug: subject }]));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests[1].path, notesPath + '&subject=' + subject);
  requests[1].resolve(Response.json({ notes: [] }));
  assert.equal(await work, notesPath + '&subject=' + subject);
});
