import test from 'node:test';
import assert from 'node:assert/strict';
import { issueNotesView, readNotesView, notesViewRoute } from '../lib/android-notes-view.js';
import { codeHash } from '../lib/extension-authorization.js';

test('Notes viewer is separate from native authentication and dies with the device grant', async t => {
  const native = 'a'.repeat(43), id = 'b'.repeat(64);
  const original = process.env.OGE_VAULT_MAIN_PREVIEW;
  process.env.OGE_VAULT_MAIN_PREVIEW = 'true';
  t.after(() => { if (original === undefined) delete process.env.OGE_VAULT_MAIN_PREVIEW; else process.env.OGE_VAULT_MAIN_PREVIEW = original; });
  let row = { _id: id, tokenHash: codeHash(native), owner: 'owner', version: 0, expiresAt: new Date(Date.now() + 60000) };
  const users = { findOne: async () => ({ onboardingComplete: true, notesStorage: 'github', vault: { repoId: 1, installationId: 2, status: 'connected' } }) };
  const grants = {
    async findOneAndUpdate(filter, change) {
      if (row?._id !== filter._id || row.tokenHash !== filter.tokenHash) return null;
      Object.assign(row, change.$set); return row;
    },
    async findOne(f) { return row && row._id === f._id && row.notesViewHash === f.notesViewHash && row.expiresAt > f.expiresAt.$gt ? row : null; },
  };
  const db = { collection: name => name === 'users' ? users : grants };
  const bearer = id + '.' + native;
  const view = await issueNotesView(db, 'Bearer ' + bearer);
  assert.deepEqual(await readNotesView(db, view.credential), { user: { id: 'owner', sessionVersion: 0 } });
  assert.equal(await readNotesView(db, bearer), null);
  assert.equal(await issueNotesView(db, 'Bearer ' + view.credential), null);
  row = null;
  assert.equal(await readNotesView(db, view.credential), null);
  assert.equal(notesViewRoute('/api/account', 'DELETE'), false);
  assert.equal(notesViewRoute('/api/vault/media', 'DELETE'), false);
  assert.equal(notesViewRoute('/vault/notes', 'POST'), false);
  assert.equal(notesViewRoute('/api/vault/drafts', 'PUT'), true);
});
