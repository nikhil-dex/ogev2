import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { listVaultNotePage, validatedNote } from '../lib/oge-vault-notes.js';
import { VaultGitHubError } from '../lib/oge-vault-github.js';
import { orderVaultFilesByCreation } from '../lib/note-picker-index.js';
import { pickerTitleKey } from '../lib/note-picker-titles.js';
import { compareNotes, readerSequenceForNote } from '../lib/oge-note-reader-sequence.js';

const sha = (text) => createHash('sha1').update(text).digest('hex');
const subjectId = randomUUID();

function fixture(count) {
  const head = { value: sha('commit-1') };
  const treeSha = sha('tree-1');
  const entries = [];
  const blobs = new Map();
  for (let i = 0; i < count; i++) {
    const id = randomUUID();
    const note = validatedNote({ subjectId, heading: 'Note ' + i, answer: 'GitHub-only body' }, { id });
    const text = JSON.stringify(note);
    const blobSha = sha(text);
    entries.push({ path: 'notes/' + id + '.json', type: 'blob', sha: blobSha, size: Buffer.byteLength(text) });
    blobs.set(blobSha, { encoding: 'base64', content: Buffer.from(text).toString('base64') });
  }
  const requests = [];
  const client = {
    branch: 'main',
    async call(path) {
      requests.push(path);
      if (path === '/git/ref/heads/main') return { object: { sha: head.value } };
      if (path.startsWith('/git/commits/')) return { tree: { sha: treeSha } };
      if (path === '/git/trees/' + treeSha + '?recursive=1') return { truncated: false, tree: entries };
      if (path.startsWith('/git/blobs/')) return blobs.get(path.slice('/git/blobs/'.length));
      throw new Error('Unexpected GitHub call: ' + path);
    },
  };
  return { client, head, entries, blobs, requests };
}

test('Git tree pages traverse 1201 private notes without truncation or duplicate IDs', async () => {
  const f = fixture(1201);
  let cursor = null;
  let total = 0;
  const unique = new Set();
  do {
    const result = await listVaultNotePage(f.client, { cursor, limit: 25 });
    assert.equal(result.total, 1201);
    assert.equal(result.snapshot, sha('commit-1'));
    assert.ok(result.notes.length <= 25);
    for (const note of result.notes) {
      assert.equal(note.answer, 'GitHub-only body');
      assert.ok(!unique.has(note.id));
      unique.add(note.id);
    }
    total += result.notes.length;
    cursor = result.nextCursor;
  } while (cursor);
  assert.equal(total, 1201);
  assert.equal(unique.size, 1201);
  assert.equal(f.requests.filter((path) => path.startsWith('/git/blobs/')).length, 1201);
});

test('creation order is strict across pages even for edited, pinned and previously indexed notes', async () => {
  const f = fixture(0);
  const repoId = 17;
  const ownerId = 'owner';
  f.client.vault = { repoId };
  const date = (day) => '2026-12-' + day + 'T00:00:00.000Z';
  const rows = new Map();
  function addNote(suffix, createdAt, updatedAt, pinned = false, subject = subjectId) {
    const id = '00000000-0000-4000-8000-00000000000' + suffix;
    const note = validatedNote({ subjectId: subject, heading: 'Note ' + suffix, answer: 'Body', createdAt, pinned },
      { id, now: updatedAt });
    const text = JSON.stringify(note);
    const version = sha(text);
    f.entries.push({ path: 'notes/' + id + '.json', type: 'blob', sha: version });
    f.blobs.set(version, { encoding: 'base64', content: Buffer.from(text).toString('base64') });
    rows.set(pickerTitleKey(ownerId, repoId, id), { id, version, updatedAt });
    return id;
  }
  const olderSubject = randomUUID();
  const oldest = addNote('1', date('01'), date('09'), true, olderSubject);
  const middle = addNote('2', date('02'), date('08'), false, olderSubject);
  const newest = addNote('3', date('03'), date('03'));
  const tied = addNote('4', date('03'), date('05'));
  const db = { collection(name) {
    assert.equal(name, 'notePickerTitles');
    return {
      find: ({ _id }) => ({ toArray: async () => _id.$in.map(key => rows.get(key)).filter(Boolean) }),
      bulkWrite: async writes => {
        for (const { updateOne } of writes) rows.set(updateOne.filter._id, updateOne.update.$set);
      },
    };
  } };
  const orderByCreation = (files, subject) => orderVaultFilesByCreation(db, f.client, ownerId, files, subject);
  const first = await listVaultNotePage(f.client, { limit: 2, orderByCreation });
  assert.deepEqual(first.notes.map(note => note.id), [newest, tied]);
  assert.ok([...rows.values()].every(row => row.createdAt && !('answer' in row)));
  f.requests.length = 0;
  const second = await listVaultNotePage(f.client, { limit: 2, cursor: first.nextCursor, orderByCreation });
  assert.deepEqual(second.notes.map(note => note.id), [middle, oldest]);
  assert.equal(second.nextCursor, null);
  assert.equal(f.requests.filter(path => path.startsWith('/git/blobs/')).length, 2);
  await assert.rejects(() => listVaultNotePage(f.client, { cursor: first.nextCursor }), TypeError);
  f.requests.length = 0;
  const subjectPage = await listVaultNotePage(f.client, { limit: 1, subject: olderSubject, orderByCreation });
  assert.deepEqual(subjectPage.notes.map(note => note.id), [middle]);
  assert.equal(subjectPage.total, 2);
  assert.equal(subjectPage.libraryTotal, 4);
  assert.equal(f.requests.filter(path => path.startsWith('/git/blobs/')).length, 1);
  await assert.rejects(() => listVaultNotePage(f.client,
    { orderByCreation, subject: subjectId, cursor: subjectPage.nextCursor }), TypeError);
  const subjectEnd = await listVaultNotePage(f.client,
    { limit: 1, orderByCreation, subject: olderSubject, cursor: subjectPage.nextCursor });
  assert.deepEqual(subjectEnd.notes.map(note => note.id), [oldest]);
  assert.equal(subjectEnd.nextCursor, null);
  const notes = [...second.notes, ...first.notes].map(note => ({ ...note, subjectSlug: subjectId }));
  assert.deepEqual(notes.sort((a, b) => compareNotes(a, b, 'created-desc')).map(note => note.id),
    [newest, tied, middle, oldest]);
  assert.deepEqual(readerSequenceForNote(notes[3], first.notes, notes, 'created-desc').map(note => note.id),
    [newest, tied, middle, oldest]);
});

test('pagination aborts when GitHub head changed between pages', async () => {
  const f = fixture(3);
  const first = await listVaultNotePage(f.client, { limit: 1 });
  assert.ok(first.nextCursor);
  f.head.value = sha('new-commit');
  await assert.rejects(() => listVaultNotePage(f.client, {
    cursor: first.nextCursor, limit: 1,
  }), (err) => err instanceof VaultGitHubError && err.message === 'vault-page-stale');
  assert.equal(f.requests.filter((path) => path.startsWith('/git/blobs/')).length, 1);
});

test('invalid or out of bounds cursor fails closed', async () => {
  const f = fixture(2);
  for (const cursor of [
    '../danger', 'not_a_cursor', Buffer.from(JSON.stringify(['f'.repeat(40), -1])).toString('base64url'),
    Buffer.from(JSON.stringify(['f'.repeat(40), 999])).toString('base64url'),
  ]) {
    await assert.rejects(() => listVaultNotePage(f.client, { cursor, limit: 1 }),
      (err) => err instanceof TypeError || err instanceof VaultGitHubError);
  }
  await assert.rejects(() => listVaultNotePage(f.client, { limit: 26 }), TypeError);
});

test('truncated, malformed, and oversized Git trees are rejected', async () => {
  const f = fixture(2);
  const original = f.client.call;
  f.client.call = (path) => path.startsWith('/git/trees/')
    ? { truncated: true, tree: f.entries } : original(path);
  await assert.rejects(() => listVaultNotePage(f.client),
    (err) => err.message === 'vault-tree-too-large');
  f.client.call = original;
  f.entries[0].path = 'notes/../escape.json';
  await assert.rejects(() => listVaultNotePage(f.client),
    (err) => err.message === 'vault-note-directory-invalid');
  f.entries[0].path = 'notes/' + randomUUID() + '.json';
  f.entries[0].size = 40000;
  await assert.rejects(() => listVaultNotePage(f.client),
    (err) => err.message === 'vault-note-directory-invalid');
});

test('paged GitHub route stays staging-only and contains no MongoDB note writes', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../app/api/vault/notes/route.js', import.meta.url), 'utf8');
  assert.match(source, /params\.get\('paged'\) === 'true'/);
  assert.match(source, /listVaultNotePage\(ctx\.client, \{ limit, cursor \}\)/);
  assert.match(source, /OGE_VAULT_NOTE_API_PREVIEW === 'true'/);
  assert.doesNotMatch(source, /collection\(['"]notes['"]\)/);
});

test('500-note picker reuses titles, follows external edits and removes deleted selections', async () => {
  const { indexedSubjectNotes } = await import('../lib/note-picker-index.js');
  const f = fixture(500);
  f.client.vault = { repoId: 17 };
  const titles = new Map();
  let saved;
  const db = { collection(name) {
    if (name === 'notePickerTitles') return {
      find: filter => ({ toArray: async () => filter._id.$in.map(key => titles.get(key)).filter(Boolean) }),
      bulkWrite: async writes => {
        for (const { updateOne } of writes) titles.set(updateOne.filter._id, updateOne.update.$set);
      },
    };
    return {
      aggregate: ([{ $match: filter }, { $project: projection }]) => ({ next: async () => {
        if (filter._id !== saved?._id || saved.head !== filter.head) return null;
        const [array, offset, count] = projection.page.$slice;
        const subject = array.$ifNull[0].split('.')[1];
        const items = saved.subjects[subject] || [];
        return { page: items.slice(offset, offset + count),
          selectedExists: items.some(item => item.id === projection.selectedExists?.$in[0]) };
      } }),
      updateOne: async (scope, change) => { saved = { ...scope, ...change.$set }; },
    };
  } };
  const read = (offset, selected) => indexedSubjectNotes(db, f.client, 'owner', subjectId, offset, selected);
  const page = await read(0);
  assert.equal(f.requests.length, 503);
  assert.equal(page.notes.length, 5);
  assert.equal(page.hasMore, true);
  assert.ok([...titles.values()].every(row => !('answer' in row)));
  f.requests.length = 0;
  assert.deepEqual((await read(0)).notes, page.notes);
  const second = await read(5, page.notes[0].id);
  assert.equal(second.selectedExists, true);
  assert.equal(new Set([...page.notes, ...second.notes].map(n => n.id)).size, 10);
  assert.deepEqual(f.requests, ['/git/ref/heads/main', '/git/ref/heads/main']);
  const removed = page.notes[0].id;
  f.entries.splice(f.entries.findIndex(e => e.path.includes(removed)), 1);
  const edited = f.entries[0];
  const updated = JSON.parse(Buffer.from(f.blobs.get(edited.sha).content, 'base64'));
  updated.heading = 'External edit';
  updated.updatedAt = '2099-01-01T00:00:00.000Z';
  const text = JSON.stringify(updated);
  edited.sha = sha(text);
  f.blobs.set(edited.sha, { encoding: 'base64', content: Buffer.from(text).toString('base64') });
  f.head.value = sha('external changes');
  f.requests.length = 0;
  const reconciled = await read(0, removed);
  assert.equal(reconciled.selectedExists, false);
  assert.equal(reconciled.notes[0].heading, 'External edit');
  assert.equal(f.requests.length, 4);
});
