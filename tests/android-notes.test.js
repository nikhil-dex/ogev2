import test from 'node:test';
import assert from 'node:assert/strict';
import { androidNotes } from '../lib/android-notes.js';
import { validatedNote } from '../lib/oge-vault-notes.js';

test('a lost mobile save response can be reconciled without a duplicate write or overwriting newer edits', async t => {
  const old = process.env.OGE_VAULT_MAIN_PREVIEW;
  process.env.OGE_VAULT_MAIN_PREVIEW = 'true';
  t.after(() => { if (old === undefined) delete process.env.OGE_VAULT_MAIN_PREVIEW; else process.env.OGE_VAULT_MAIN_PREVIEW = old; });
  const id = '12345678-1234-4123-8123-123456789abc';
  const subject = '12345678-1234-4123-8123-123456789abd';
  const original = 'a'.repeat(40);
  const vault = { repoId: 7, installationId: 8, status: 'connected' };
  let note = validatedNote({ heading: 'Revision', answer: 'Original', subjectId: subject, pinned: true }, { id });
  let sha = original, writes = 0, pending = false;
  const db = { collection(name) {
    return {
      findOne: async () => ({
        androidLoginGrants: { owner: 'owner', version: 0 }, subjects: { slug: subject },
        users: { vault, onboardingComplete: true, notesStorage: 'github' }, vault_drafts: pending ? {} : null,
      })[name],
      updateOne: async () => ({ matchedCount: 1 }),
      findOneAndUpdate: async () => ({ count: 1 }),
    };
  } };
  const client = { vault, branch: 'main', async call(path, options) {
    if (options?.method === 'PUT') {
      writes++;
      assert.equal(options.body.sha, sha);
      note = JSON.parse(Buffer.from(options.body.content, 'base64'));
      sha = 'b'.repeat(40);
      throw new Error('response lost after commit');
    }
    return { type: 'file', sha, encoding: 'base64', content: Buffer.from(JSON.stringify(note)).toString('base64') };
  } };
  const url = 'https://oge.test/api/android/notes?repo=7&subject=' + subject + '&id=' + id;
  const headers = { authorization: 'Bearer ' + 'a'.repeat(64) + '.' + 'b'.repeat(43) };
  const deps = { database: async () => db, noteClient: async () => client };
  const save = (answer, version = original) => androidNotes(new Request(url, {
    method: 'PUT', headers, body: JSON.stringify({ answer, version }),
  }), true, deps);
  assert.equal((await androidNotes(new Request(url), false, deps)).status, 401);
  pending = true;
  assert.equal((await save('Edited')).status, 409);
  pending = false;
  assert.equal((await save('Edited')).status, 503);
  const read = await androidNotes(new Request(url, { headers }), false, deps);
  assert.equal((await read.json()).answer, 'Edited');
  assert.equal((await save('Edited')).status, 200);
  assert.equal((await save('Overwrite stale')).status, 409);
  assert.equal(note.pinned, true);
  assert.equal(writes, 1);
});
