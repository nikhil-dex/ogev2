import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { withAtomicBackupImport } from '../lib/atomic-backup-import.js';
import { withActiveOwnerMutation } from '../lib/active-owner-mutation.js';
import { recordWorkspaceActivity } from '../lib/record-workspace-activity.js';
import { getWorkspaceAnalytics } from '../lib/oge-admin-analytics.js';
import { deleteSubjectAtomically } from '../lib/atomic-subject-deletion.js';
import { deleteAccountDataAtomically, ACCOUNT_OWNER_COLLECTIONS } from '../lib/account-deletion-transaction.js';
import { promoteStagedVaultFileIndex } from '../lib/oge-vault-file-index-promotion.js';
import { reconcileVaultFileIndexVerification } from '../lib/oge-vault-file-index-recovery.js';
import { reconcileConfirmedVaultDraft } from '../lib/oge-vault-save-finalize.js';
import { retireConfirmedVaultDraftWithReceipt, readConfirmedVaultSaveReceipt } from '../lib/oge-vault-save-receipt.js';
import { inspectVaultLegacyData } from '../lib/oge-vault-legacy-inventory.js';
import { inspectLegacyCutoverForOwner } from '../lib/oge-vault-cutover-guard.js';
import { withVaultOwnerDraftWrite, withVaultOwnerImportExclusive } from '../lib/oge-vault-import-fence.js';
import { inspectVaultImportLockReadOnly } from '../lib/oge-vault-import-lock-inspection.js';
import { releasePreWriteVaultImportLockInStaging } from '../lib/oge-vault-import-lock-prewrite-release.js';
import { inspectVaultImportAttemptEvidenceReadOnly } from '../lib/oge-vault-import-attempt-evidence.js';
import { inspectVaultImportArchiveContentReadOnly } from '../lib/oge-vault-import-archive-proof.js';
import { approvedVaultImportCommitMessage, validateVaultNotesImportApproval } from '../lib/oge-vault-backup-import-commit.js';
import { validatedNote } from '../lib/oge-vault-notes.js';
import { issuePluginCode, exchangePluginCode, authenticatePluginToken, revokePluginGrant, pkceChallenge } from '../lib/oge-plugin-oauth.js';
import { handlePluginMcp } from '../lib/oge-plugin-mcp.js';
import { executeOgeNoteTool } from '../lib/oge-plugin-notes.js';
import { restoreRetiredEmptyVaultSubject } from '../lib/oge-vault-empty-subject-restore.js';
import { retireEmptyVaultSubject } from '../lib/oge-vault-empty-subject-retirement.js';
import { sealDraft } from '../lib/oge-vault-hybrid-drafts.js';
import { fixture as gitFixture } from './helpers/vault-git-fixture.js';

const uri = process.env.OGE_TEST_MONGODB_URI;
const realDatabase = { skip: !uri ? 'Set OGE_TEST_MONGODB_URI for isolated replica-set integration tests' : false };
const epochA = 'a0e31394-d318-4b1e-a01b-e9f74636db6a';
const epochB = 'b8e48f26-640c-4dfa-89d8-d6d68c302809';

async function isolatedDatabase(run) {
  // CI tests only ever connect to a local disposable Docker replica set.
  // Never accept an Atlas or remote URI, even with the opt-in flag.
  if (!uri || !/^mongodb:\/\/(?:localhost|127\.0\.0\.1):27017\/(?:\?|$)/.test(uri)) {
    throw new Error('Use only a disposable local MongoDB replica set on port 27017');
  }
  if (process.env.OGE_ALLOW_MONGO_INTEGRATION_TESTS !== 'YES_DISPOSABLE_DATABASE') {
    throw new Error('Set OGE_ALLOW_MONGO_INTEGRATION_TESTS=YES_DISPOSABLE_DATABASE; tests create/drop test databases');
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, maxPoolSize: 4 });
  await client.connect();
  const name = 'oge_ci_' + randomUUID().replaceAll('-', '');
  const db = client.db(name);
  try {
    const hello = await db.admin().command({ hello: 1 });
    assert.ok(hello.setName, 'MongoDB integration tests require a replica set');
    await run(db);
  } finally {
    try { await db.dropDatabase(); } finally { await client.close(); }
  }
}

test('workspace analytics counts distinct visits and mature signup cohorts', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const when = day => new Date('2026-12-' + day + 'T08:00:00Z');
    const users = db.collection('users');
    await users.createIndex({ 'workspaceActivity.day': 1 }, { sparse: true });
    await users.insertMany([
      { googleSub: 'owner-A', sessionVersion: epochA, createdAt: when('01'), onboardingComplete: true,
        workspaceActivity: [{ day: '2026-01-01', modules: ['notes'] }] },
      { googleSub: 'owner-B', sessionVersion: epochA, createdAt: when('01') },
      { googleSub: 'owner-C', sessionVersion: epochA, createdAt: when('09') },
      { googleSub: 'owner-D', sessionVersion: epochB, createdAt: when('10') },
    ]);
    const visit = (owner, module, day, version = epochA) => recordWorkspaceActivity(db, owner, version, module, when(day));
    const before = await getWorkspaceAnalytics(db, 30, when('10'));
    assert.equal(before.newUsers, 4);
    assert.equal(before.active, 0);

    await Promise.all([
      visit('owner-A', 'notes', '01'),
      visit('owner-A', 'notes', '01'),
      visit('owner-A', 'files', '01'),
    ]);
    await visit('owner-A', 'notes', '02');
    await visit('owner-A', 'notes', '08');
    await visit('owner-B', 'notes', '02');
    await visit('owner-C', 'calendar', '09');
    await visit('owner-C', 'calendar', '10');
    await visit('owner-D', 'notes', '10', epochA);
    assert.equal((await users.findOne({ googleSub: 'owner-D' })).workspaceActivity, undefined);
    const first = (await users.findOne({ googleSub: 'owner-A' })).workspaceActivity
      .find(row => row.day === '2026-12-01');
    assert.deepEqual([...first.modules].sort(), ['files', 'notes']);
    const stats = await getWorkspaceAnalytics(db, 30, when('10'));
    assert.equal(stats.trackingSince, '2026-12-01');
    assert.equal(stats.trend[0].active, null);
    assert.equal(stats.trend.find(row => row.day === '2026-12-02').active, 2);
    assert.equal(stats.todayActive, 1);
    assert.equal(stats.active, 3);
    assert.equal(stats.repeat, 2);
    assert.equal(stats.onboarded, 1);
    assert.deepEqual(stats.modules.map(row => [row.id, row.users]), [['notes', 2], ['files', 1], ['calendar', 1]]);
    assert.deepEqual(stats.retention.map(({ accounts, returned }) => [accounts, returned]), [[2, 2], [2, 1], [0, 0]]);
  });
});

test('real MongoDB transaction commits owner and note together', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertOne({ googleSub: 'owner-A', sessionVersion: epochA });
    const result = await withActiveOwnerMutation(db, 'owner-A', async (session) => {
      await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'good' }, { session });
      return 'saved';
    }, { sessionVersion: epochA });
    assert.equal(result, 'saved');
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 1);
    assert.ok((await db.collection('users').findOne({ googleSub: 'owner-A' })).updatedAt instanceof Date);
  });
});

test('real MongoDB transaction rolls back all collection writes on failure', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertOne({ googleSub: 'owner-A', sessionVersion: epochA });
    await assert.rejects(withActiveOwnerMutation(db, 'owner-A', async (session) => {
      await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'should-rollback' }, { session });
      await db.collection('subjects').insertOne({ ownerId: 'owner-A', slug: 'should-rollback' }, { session });
      throw new Error('intentional rollback');
    }, { sessionVersion: epochA }), /intentional rollback/);
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 0);
    assert.equal(await db.collection('subjects').countDocuments({ ownerId: 'owner-A' }), 0);
    assert.equal((await db.collection('users').findOne({ googleSub: 'owner-A' })).updatedAt, undefined);
  });
});

test('real MongoDB refuses stale session after account recreation and isolates owners', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertMany([
      { googleSub: 'owner-A', sessionVersion: epochB },
      { googleSub: 'owner-B', sessionVersion: epochA },
    ]);
    await assert.rejects(withActiveOwnerMutation(db, 'owner-A', async (session) => {
      await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'unauthorized' }, { session });
    }, { sessionVersion: epochA }), /Account session no longer exists/);
    assert.equal(await db.collection('notes').countDocuments({}), 0);
    await withActiveOwnerMutation(db, 'owner-B', async (session) => {
      await db.collection('notes').insertOne({ ownerId: 'owner-B', heading: 'private' }, { session });
    }, { sessionVersion: epochA });
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 0);
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-B' }), 1);
  });
});

test('real MongoDB subject cascade deletion removes owned notes atomically', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertOne({ googleSub: 'owner-A', sessionVersion: epochA });
    await db.collection('subjects').insertMany([
      { _id: 'subject-1', ownerId: 'owner-A', slug: 'first' },
      { _id: 'subject-2', ownerId: 'owner-A', slug: 'second' },
      { _id: 'other-subject', ownerId: 'owner-B', slug: 'first' },
    ]);
    await db.collection('notes').insertMany([
      { ownerId: 'owner-A', subjectSlug: 'first', heading: 'delete me' },
      { ownerId: 'owner-A', subjectSlug: 'second', heading: 'keep me' },
      { ownerId: 'owner-B', subjectSlug: 'first', heading: 'other user' },
    ]);
    assert.deepEqual(await deleteSubjectAtomically(db, 'owner-A', 'first', { sessionVersion: epochA }), { status: 'deleted' });
    assert.equal(await db.collection('subjects').countDocuments({ ownerId: 'owner-A' }), 1);
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 1);
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-B' }), 1);
    assert.deepEqual(await deleteSubjectAtomically(db, 'owner-A', 'second', { sessionVersion: epochA }), { status: 'last-subject' });
    assert.equal(await db.collection('subjects').countDocuments({ ownerId: 'owner-A' }), 1);
  });
});

test('real MongoDB backup helper rolls back a multi-collection partial restore', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await assert.rejects(withAtomicBackupImport(db, async (session) => {
      await db.collection('subjects').insertOne({ ownerId: 'owner-A', slug: 'restored' }, { session });
      await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'restored' }, { session });
      throw new Error('restore interrupted');
    }), /restore interrupted/);
    assert.equal(await db.collection('subjects').countDocuments({}), 0);
    assert.equal(await db.collection('notes').countDocuments({}), 0);
  });
});

test('real MongoDB account deletion and re-registration reject an old in-flight session', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertOne({ googleSub: 'owner-A', sessionVersion: epochA });
    await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'old account note' });

    await withAtomicBackupImport(db, async (session) => {
      await db.collection('notes').deleteMany({ ownerId: 'owner-A' }, { session });
      const deleted = await db.collection('users').deleteOne(
        { googleSub: 'owner-A', sessionVersion: epochA }, { session },
      );
      assert.equal(deleted.deletedCount, 1);
    });
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 0);
    await db.collection('users').insertOne({ googleSub: 'owner-A', sessionVersion: epochB });

    await assert.rejects(
      withActiveOwnerMutation(db, 'owner-A', async (session) => {
        await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'stale request' }, { session });
      }, { sessionVersion: epochA }),
      /Account session no longer exists/,
    );
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 0);
    await withActiveOwnerMutation(db, 'owner-A', async (session) => {
      await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'new account note' }, { session });
    }, { sessionVersion: epochB });
    assert.deepEqual(
      (await db.collection('notes').find({ ownerId: 'owner-A' }).toArray()).map((note) => note.heading),
      ['new account note'],
    );
  });
});

test('real MongoDB snapshot export keeps a consistent view during concurrent writes', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertOne({ googleSub: 'owner-A', sessionVersion: epochA });
    await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'before snapshot' });

    const snapshot = await withAtomicBackupImport(db, async (session) => {
      const user = await db.collection('users').findOne(
        { googleSub: 'owner-A', sessionVersion: epochA }, { session },
      );
      assert.ok(user);
      const before = await db.collection('notes').find(
        { ownerId: 'owner-A' }, { session },
      ).toArray();
      assert.equal(before.length, 1);

      // A separate connection/operation inserts after the transaction snapshot
      // was established. This write should not appear on the same snapshot.
      await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'after snapshot' });
      const after = await db.collection('notes').find(
        { ownerId: 'owner-A' }, { session },
      ).toArray();
      return { before, after };
    });
    assert.deepEqual(snapshot.before.map((note) => note.heading), ['before snapshot']);
    assert.deepEqual(snapshot.after.map((note) => note.heading), ['before snapshot']);
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 2);
  });
});

test('real account deletion helper removes all owned collections but preserves another user', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertMany([
      { googleSub: 'owner-A', sessionVersion: epochA, geminiApiKey: { encrypted: 'synthetic' } },
      { googleSub: 'owner-B', sessionVersion: epochB },
    ]);
    for (const name of ACCOUNT_OWNER_COLLECTIONS) {
      await db.collection(name).insertMany([
        { ownerId: 'owner-A', marker: 'delete' },
        { ownerId: 'owner-B', marker: 'keep' },
      ]);
    }
    assert.deepEqual(await deleteAccountDataAtomically(db, 'owner-A', epochA), { deleted: true });
    assert.equal(await db.collection('users').countDocuments({ googleSub: 'owner-A' }), 0);
    assert.equal(await db.collection('users').countDocuments({ googleSub: 'owner-B' }), 1);
    for (const name of ACCOUNT_OWNER_COLLECTIONS) {
      assert.equal(await db.collection(name).countDocuments({ ownerId: 'owner-A' }), 0, name);
      assert.equal(await db.collection(name).countDocuments({ ownerId: 'owner-B' }), 1, name);
    }
  });
});

test('real account deletion helper refuses a stale signed session after re-registration', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertOne({ googleSub: 'owner-A', sessionVersion: epochB });
    await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'replacement account note' });
    await assert.rejects(deleteAccountDataAtomically(db, 'owner-A', epochA), /Account session changed/);
    assert.equal(await db.collection('users').countDocuments({ googleSub: 'owner-A', sessionVersion: epochB }), 1);
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 1);
  });
});

test('real overlapping note insert and deletion cannot commit orphaned data', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertOne({ googleSub: 'owner-A', sessionVersion: epochA });
    // Keep the mutation transaction open after writing the user account row,
    // while the deletion is initiated from a distinct MongoDB session.
    let signalStarted;
    let releaseMutation;
    const started = new Promise((resolve) => { signalStarted = resolve; });
    const proceed = new Promise((resolve) => { releaseMutation = resolve; });
    const mutation = withActiveOwnerMutation(db, 'owner-A', async (session) => {
      signalStarted();
      await proceed;
      await db.collection('notes').insertOne({ ownerId: 'owner-A', heading: 'simultaneous note' }, { session });
      return 'committed note';
    }, { sessionVersion: epochA });
    await started;
    const deletion = deleteAccountDataAtomically(db, 'owner-A', epochA);
    // Both operations have now been launched before either finishes.
    releaseMutation();
    const outcomes = await Promise.allSettled([mutation, deletion]);
    // MongoDB may resolve the write conflict by aborting/retrying one
    // transaction. Both results are acceptable *only* if the invariants hold.
    const user = await db.collection('users').findOne({ googleSub: 'owner-A' });
    const noteCount = await db.collection('notes').countDocuments({ ownerId: 'owner-A' });
    if (!user) assert.equal(noteCount, 0, 'deleted account must have no orphaned notes');
    if (outcomes[1].status === 'fulfilled') {
      assert.equal(user, null, 'successful deletion must remove account');
      assert.equal(noteCount, 0, 'successful deletion must remove concurrent notes');
    } else {
      // A transaction conflict can abort deletion without deleting anything.
      // A fresh retry after the concurrent mutation must cleanly complete.
      assert.ok(user, 'aborted deletion must leave an account to retry');
      assert.deepEqual(await deleteAccountDataAtomically(db, 'owner-A', epochA), { deleted: true });
      assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 0);
    }
  });
});

/**
 * Real replica-set B6 tests: exercise the SAME MongoDB transaction that
 * publishes staged metadata, not mocked collection semantics.
 * GitHub is stubbed, so these do not claim live GitHub verification.
 */
function fileIndexPromotionFixture(count = 501) {
  const ownerId = 'vault-index-' + randomUUID();
  const repoId = 881;
  const operationId = randomUUID();
  const sessionVersion = randomUUID();
  const subjectId = randomUUID();
  const snapshot = 'a'.repeat(40);
  const notes = Array.from({ length: count }, () => {
    const noteId = randomUUID();
    return { noteId, subjectId, path: 'notes/' + noteId + '.json',
      blobSha: 'b'.repeat(40) };
  }).sort((a, b) => a.noteId.localeCompare(b.noteId));
  const scope = { ownerId, repoId };
  const identity = { ownerId, repoId };
  const client = { branch: 'main', vault: { repoId } };
  const credential = { sessionVersion };
  const treeReader = async () => ({ snapshot, notes });
  const headReader = async () => snapshot;
  const promote = (db, extra = {}) => promoteStagedVaultFileIndex(
    db, client, identity,
    { operationId, credential, treeReader, headReader, ...extra });
  const seed = async (db) => {
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault: { status: 'connected', repoId },
    });
    await db.collection('vault_file_index_state').insertOne({
      ...scope, state: 'bootstrap-staged', operationId, snapshot,
      totalNotes: notes.length, nextOffset: notes.length,
    });
    await db.collection('vault_file_index_bootstrap').insertMany(notes.map((note, ordinal) => ({
      ...scope, operationId, ordinal, ...note,
    })));
    const oldNoteId = randomUUID();
    await db.collection('vault_files').insertOne({
      ...scope, noteId: oldNoteId, subjectId, status: 'present',
      path: 'notes/' + oldNoteId + '.json', blobSha: 'c'.repeat(40),
      lastSeenSnapshot: snapshot,
    });
    return oldNoteId;
  };
  return { scope, identity, client, credential, operationId, snapshot,
    notes, seed, promote };
}

test('real MongoDB commits 501 GitHub-derived metadata rows and tombstone together', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const f = fileIndexPromotionFixture();
    await db.collection('vault_files').createIndex({ ownerId: 1, repoId: 1, noteId: 1 },
      { unique: true });
    const oldNoteId = await f.seed(db);
    const status = await f.promote(db);
    assert.equal(status.status, 'ready');
    assert.equal(status.indexed, 501);
    assert.equal(await db.collection('vault_files').countDocuments({
      ...f.scope, status: 'present' }), 501);
    const old = await db.collection('vault_files').findOne({
      ...f.scope, noteId: oldNoteId });
    assert.equal(old.status, 'missing');
    assert.equal((await db.collection('vault_file_index_state').findOne(f.scope)).state,
      'ready');
    const documents = await db.collection('vault_files').find(f.scope).toArray();
    assert.ok(documents.every((row) =>
      !Object.hasOwn(row, 'answer') && !Object.hasOwn(row, 'heading') &&
      !Object.hasOwn(row, 'tags') && !Object.hasOwn(row, 'content')));
  });
});

test('real MongoDB aborts all publication rows and state on failure after first 250', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const f = fileIndexPromotionFixture();
    const oldNoteId = await f.seed(db);
    let bulks = 0;
    const faultDb = {
      client: db.client,
      collection(name) {
        const collection = db.collection(name);
        if (name !== 'vault_files') return collection;
        return new Proxy(collection, {
          get(target, property) {
            if (property === 'bulkWrite') {
              return async (...args) => {
                bulks++;
                if (bulks === 2) throw new Error('synthetic-batch-2-failure');
                return target.bulkWrite(...args);
              };
            }
            const value = Reflect.get(target, property, target);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      },
    };
    await assert.rejects(f.promote(faultDb), /synthetic-batch-2-failure/);
    assert.equal(bulks, 2);
    assert.equal(await db.collection('vault_files').countDocuments(f.scope), 1);
    assert.equal((await db.collection('vault_files').findOne({
      ...f.scope, noteId: oldNoteId })).status, 'present');
    const state = await db.collection('vault_file_index_state').findOne(f.scope);
    assert.equal(state.state, 'bootstrap-staged');
    assert.equal(state.nextOffset, 501);
    // Staged metadata remains so a verified operator retry is possible.
    assert.equal(await db.collection('vault_file_index_bootstrap').countDocuments({
      ...f.scope, operationId: f.operationId }), 501);
  });
});

test('real MongoDB resolves interrupted post-commit verification without rewriting notes', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const f = fileIndexPromotionFixture(51);
    await f.seed(db);
    let reads = 0;
    const result = await f.promote(db, {
      headReader: async () => {
        if (++reads === 1) return f.snapshot;
        throw new Error('synthetic lost GitHub response');
      },
    });
    assert.equal(result.status, 'verifying');
    assert.equal((await db.collection('vault_file_index_state').findOne(f.scope)).state,
      'verifying');

    const scan = async (_client, scope, { existingRows }) => {
      assert.equal(existingRows.length, 51);
      return { ...scope, snapshot: f.snapshot, totalNotes: 51,
        files: f.notes.map((note) => ({ ...scope,
          noteId: note.noteId, subjectId: note.subjectId,
          path: note.path, blobSha: note.blobSha })),
        advisoryOnly: true };
    };
    const recovery = await reconcileVaultFileIndexVerification(db, f.client,
      f.identity, { credential: f.credential, scanner: scan,
        headReader: async () => f.snapshot });
    assert.equal(recovery.status, 'ready');
    assert.equal((await db.collection('vault_file_index_state').findOne(f.scope)).state,
      'ready');
    assert.equal(await db.collection('vault_files').countDocuments({
      ...f.scope, status: 'present' }), 51);
  });
});

test('real MongoDB account deletion blocks connected GitHub Vaults without removing their mapping', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'vault-owner-' + randomUUID();
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion: epochA,
      vault: { status: 'connected', repoId: 771, installationId: 99 },
    });
    await db.collection('vault_drafts').insertOne({
      ownerId, repoId: 771, noteId: randomUUID(),
      encrypted: { ciphertext: 'synthetic-test-only' },
    });
    await assert.rejects(deleteAccountDataAtomically(db, ownerId, epochA),
      /Vault account deletion is disabled/);
    assert.equal(await db.collection('users').countDocuments({ googleSub: ownerId }), 1);
    assert.equal(await db.collection('vault_drafts').countDocuments({ ownerId }), 1);
  });
});

test('real MongoDB account deletion blocks orphaned drafts and file-index recovery records', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    for (const collectionName of [
      'vault_drafts', 'vault_file_index_state', 'vault_file_index_bootstrap',
      'vault_files', 'vault_subject_inspections', 'vault_subject_deletion_jobs',
      'vault_save_receipts',
    ]) {
      const ownerId = 'orphan-' + randomUUID();
      await db.collection('users').insertOne({ googleSub: ownerId, sessionVersion: epochA });
      await db.collection(collectionName).insertOne({ ownerId, repoId: 812 });
      await assert.rejects(deleteAccountDataAtomically(db, ownerId, epochA),
        /Vault recovery data exists/);
      assert.equal(await db.collection('users').countDocuments({ googleSub: ownerId }), 1);
      assert.equal(await db.collection(collectionName).countDocuments({ ownerId }), 1);
    }
  });
});

test('real MongoDB B7 ambiguous Save cleanup cannot remove a newer draft revision', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'b7-finalize-' + randomUUID(), repoId = 126;
    const noteId = randomUUID(), sha = 'a'.repeat(40);
    const scope = { ownerId, repoId, noteId };
    const drafts = db.collection('vault_drafts');
    await drafts.createIndex({ ownerId: 1, repoId: 1, noteId: 1 }, { unique: true });
    await drafts.insertOne({ ...scope, revision: 3,
      encrypted: { ciphertext: 'synthetic encrypted draft for test' }, status: 'pending' });
    const client = { branch: 'main', vault: { repoId } };
    const noteReader = async () => ({ id: noteId, sha });
    const verified = async () => ({ confirmed: true, sha, commitSha: 'b'.repeat(40) });

    const first = await reconcileConfirmedVaultDraft(drafts, client, scope, 3, sha, {
      inspector: verified, noteReader,
    });
    assert.equal(first.confirmed, true);
    assert.equal(first.cleared, true);
    assert.equal(await drafts.countDocuments(scope), 0);

    await drafts.insertOne({ ...scope, revision: 3,
      encrypted: { ciphertext: 'new synthetic draft' }, status: 'pending' });
    // Emulate a concurrent autosave completing after remote verification
    // but before the cleanup CAS. The older Save must not remove revision 4.
    const raced = await reconcileConfirmedVaultDraft(drafts, client, scope, 3, sha, {
      inspector: verified, noteReader: async () => {
        await drafts.updateOne({ ...scope, revision: 3 },
          { $set: { revision: 4, encrypted: { ciphertext: 'newer synthetic draft' } } });
        return { id: noteId, sha };
      },
    });
    assert.equal(raced.confirmed, true);
    assert.equal(raced.cleared, false);
    const remaining = await drafts.findOne(scope);
    assert.equal(remaining.revision, 4);
    assert.equal(remaining.encrypted.ciphertext, 'newer synthetic draft');
  });
});

test('real MongoDB B7 receipt cleanup is atomic, idempotent and GitHub reverified', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'save-receipt-' + randomUUID();
    const repoId = 389, noteId = randomUUID(), sessionVersion = randomUUID();
    const scope = { ownerId, repoId, noteId };
    const sha = 'a'.repeat(40), commitSha = 'b'.repeat(40);
    const credential = { sessionVersion };
    const client = { vault: { repoId } };
    const drafts = db.collection('vault_drafts');
    await drafts.createIndex({ ownerId: 1, repoId: 1, noteId: 1 }, { unique: true });
    await db.collection('vault_save_receipts').createIndex(
      { ownerId: 1, repoId: 1, noteId: 1 }, { unique: true });
    await db.collection('users').insertOne({ googleSub: ownerId,
      sessionVersion, vault: { status: 'connected', repoId } });
    await drafts.insertOne({ ...scope, revision: 3,
      encrypted: { ciphertext: 'test encrypted draft' } });

    const written = await retireConfirmedVaultDraftWithReceipt(
      db, scope, 3, sha, commitSha, { credential });
    assert.equal(written, true);
    assert.equal(await drafts.countDocuments(scope), 0);
    const receipt = await db.collection('vault_save_receipts').findOne(scope);
    assert.equal(receipt.revision, 3);
    assert.equal(receipt.sha, sha);
    assert.deepEqual(Object.keys(receipt).filter((field) =>
      ['heading', 'answer', 'content', 'tags', 'draft', 'encrypted'].includes(field)), []);

    const checked = await readConfirmedVaultSaveReceipt(db, client, scope, 3,
      { noteReader: async () => ({ id: noteId, sha }) });
    assert.equal(checked.confirmed, true);
    assert.equal(checked.alreadyCleared, true);
    assert.equal(await retireConfirmedVaultDraftWithReceipt(
      db, scope, 3, sha, commitSha, { credential }), false);
    assert.equal(await db.collection('vault_save_receipts').countDocuments(scope), 1);

    // A fresh encrypted autosave always takes precedence over an older receipt.
    await drafts.insertOne({ ...scope, revision: 4,
      encrypted: { ciphertext: 'newer encrypted test draft' } });
    const stale = await readConfirmedVaultSaveReceipt(db, client, scope, 3,
      { noteReader: async () => ({ id: noteId, sha }) });
    assert.equal(stale.confirmed, false);
    assert.equal(await retireConfirmedVaultDraftWithReceipt(
      db, scope, 3, sha, commitSha, { credential }), false);
    assert.equal((await drafts.findOne(scope)).revision, 4);
  });
});

test('real MongoDB B7 receipt update failure rolls back encrypted draft deletion', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'receipt-abort-' + randomUUID();
    const repoId = 390, noteId = randomUUID(), sessionVersion = randomUUID();
    const scope = { ownerId, repoId, noteId };
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault: { status: 'connected', repoId },
    });
    await db.collection('vault_drafts').insertOne({
      ...scope, revision: 2, encrypted: { ciphertext: 'must not disappear' },
    });
    const broken = { client: db.client, collection(name) {
      if (name !== 'vault_save_receipts') return db.collection(name);
      return { async updateOne() { throw new Error('synthetic-receipt-write-failure'); } };
    } };
    await assert.rejects(retireConfirmedVaultDraftWithReceipt(broken, scope,
      2, 'a'.repeat(40), 'b'.repeat(40), { credential: { sessionVersion } }),
    /synthetic-receipt-write-failure/);
    const draft = await db.collection('vault_drafts').findOne(scope);
    assert.equal(draft.revision, 2);
    assert.equal(draft.encrypted.ciphertext, 'must not disappear');
    assert.equal(await db.collection('vault_save_receipts').countDocuments(scope), 0);
  });
});

test('real MongoDB Phase C inventory is count-only and preserves notes, drafts and recovery rows', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'inventory-' + randomUUID();
    const otherOwner = 'other-inventory-' + randomUUID();
    const privateBody = 'SYNTHETIC_NOTE_BODY_NEVER_OUTPUT';
    const collections = [
      ['notes', [{ ownerId, heading: 'Sensitive fake heading', answer: privateBody },
        { heading: 'missing owner synthetic test row' }]],
      ['quickNotes', [{ ownerId, content: privateBody }]],
      ['personalQuickNotes', [{ ownerId: otherOwner, content: privateBody }]],
      ['vault_drafts', [{ ownerId, revision: 3, encrypted: { ciphertext: privateBody } }]],
      ['vault_save_receipts', [{ ownerId, revision: 2, sha: 'a'.repeat(40) }]],
      ['vault_files', [{ ownerId, repoId: 501, noteId: randomUUID(), status: 'present' }]],
      ['vault_file_index_state', [{ ownerId, repoId: 501, state: 'verifying' }]],
      ['vault_file_index_bootstrap', [{ ownerId, repoId: 501, operationId: randomUUID() }]],
      ['vault_subject_inspections', [{ ownerId, repoId: 501, operationId: randomUUID() }]],
      ['vault_subject_deletion_jobs', [{ ownerId, repoId: 501, operationId: randomUUID() }]],
    ];
    for (const [name, rows] of collections)
      await db.collection(name).insertMany(rows);

    const first = await inspectVaultLegacyData(db);
    assert.deepEqual(first.counts, { notes: 2, quickNotes: 1, personalQuickNotes: 1 });
    assert.deepEqual(first.missingOwnerCounts,
      { notes: 1, quickNotes: 0, personalQuickNotes: 0 });
    assert.equal(first.total, 4);
    assert.equal(first.protectedTotal, 7);
    assert.equal(first.cleanupAuthorized, false);
    assert.equal(first.cutoverAuthorized, false);
    assert.doesNotMatch(JSON.stringify(first), /SYNTHETIC_NOTE_BODY|Sensitive fake heading|missing owner synthetic test row|inventory-/);

    const second = await inspectVaultLegacyData(db);
    assert.deepEqual(second, first);
    for (const [name, rows] of collections)
      assert.equal(await db.collection(name).countDocuments({}), rows.length);
    assert.equal((await db.collection('notes').findOne({ ownerId })).answer, privateBody);
    assert.equal((await db.collection('vault_drafts').findOne({ ownerId })).encrypted.ciphertext,
      privateBody);
  });
});

test('real MongoDB Phase D preview blocks a legacy write when Vault connects after initial check', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'cutover-preview-' + randomUUID();
    const sessionVersion = randomUUID();
    const env = {
      OGE_VAULT_CUTOVER_GUARD_PREVIEW: 'true',
      OGE_VAULT_MAIN_PREVIEW: 'true',
      OGE_VAULT_HYBRID_DRAFT_PREVIEW: 'true',
    };
    const credential = { sessionVersion };
    await db.collection('users').insertOne({ googleSub: ownerId, sessionVersion });

    const before = await inspectLegacyCutoverForOwner(
      db, ownerId, credential, { env });
    assert.equal(before.blocked, false);

    // The user connects a valid GitHub Vault after a browser preflight but
    // before its old MongoDB note request begins a transaction.
    await db.collection('users').updateOne({ googleSub: ownerId },
      { $set: { vault: { status: 'connected',
        repoId: 704, installationId: 29 } } });

    const result = await withActiveOwnerMutation(db, ownerId, async (session) => {
      const inside = await inspectLegacyCutoverForOwner(
        db, ownerId, credential, { env, session });
      if (inside.blocked) return inside.status;
      await db.collection('notes').insertOne({
        ownerId, heading: 'MUST NOT WRITE', answer: 'synthetic legacy note',
      }, { session });
      return 201;
    }, credential);
    assert.equal(result, 409);
    assert.equal(await db.collection('notes').countDocuments({ ownerId }), 0);

    // Disabled guard preserves old production semantics until a deliberate
    // staging/production rollout is authorized.
    assert.equal((await inspectLegacyCutoverForOwner(
      db, ownerId, credential, { env: {} })).blocked, false);
  });
});

test('real MongoDB D3b2b2 import fence waits for an active encrypted draft writer', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'import-race-' + randomUUID(), repoId = 515;
    const sessionVersion = randomUUID(), noteId = randomUUID();
    const owner = { ownerId, repoId, sessionVersion };
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault: { status: 'connected', repoId },
    });
    let insideWriter, releaseWriter;
    const entered = new Promise((resolve) => { insideWriter = resolve; });
    const hold = new Promise((resolve) => { releaseWriter = resolve; });
    const writing = withVaultOwnerDraftWrite(db, owner, async () => {
      await db.collection('vault_drafts').insertOne({
        ownerId, repoId, noteId, revision: 1,
        encrypted: { ciphertext: 'encrypted synthetic draft' },
      });
      insideWriter();
      await hold;
    });
    try {
      await entered;
      await assert.rejects(withVaultOwnerImportExclusive(db, owner, async () => {
        throw new Error('import should never execute during draft write');
      }), (error) => error.status === 409);
    } finally {
      releaseWriter();
      await writing;
    }
    assert.equal(await db.collection('vault_drafts').countDocuments({ ownerId, repoId, noteId }), 1);
    assert.equal((await db.collection('users').findOne({ googleSub: ownerId })).vaultActiveDraftWriters, 0);
    assert.equal(await withVaultOwnerImportExclusive(db, owner, async () => 'approved'), 'approved');
  });
});

test('real MongoDB D3b2b2 import fence rejects cross-subject draft writes until release', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'import-exclusive-' + randomUUID(), repoId = 516;
    const sessionVersion = randomUUID(), noteId = randomUUID();
    const owner = { ownerId, repoId, sessionVersion };
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault: { status: 'connected', repoId },
    });
    let started, done;
    const entered = new Promise((resolve) => { started = resolve; });
    const hold = new Promise((resolve) => { done = resolve; });
    const importing = withVaultOwnerImportExclusive(db, owner, async () => {
      started();
      await hold;
    });
    try {
      await entered;
      await assert.rejects(withVaultOwnerDraftWrite(db, owner, async () => {
        await db.collection('vault_drafts').insertOne({
          ownerId, repoId, noteId,
          encrypted: { ciphertext: 'must never write during import' },
        });
      }), (error) => error.status === 409);
      assert.equal(await db.collection('vault_drafts').countDocuments({ ownerId }), 0);
      const locked = await db.collection('users').findOne({ googleSub: ownerId });
      assert.equal(locked.vaultImportLock.repoId, repoId);
      assert.equal(locked.vaultActiveDraftWriters ?? 0, 0);
    } finally {
      done();
      await importing;
    }
    assert.equal((await db.collection('users').findOne({ googleSub: ownerId })).vaultImportLock,
      undefined);
  });
});

test('real MongoDB D3b2b2c2 operator lock inspection returns redacted metadata and never unlocks', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'lock-inspection-' + randomUUID();
    const repoId = 702, sessionVersion = randomUUID(), operationId = randomUUID();
    const noteId = randomUUID();
    const lock = { operationId, repoId, startedAt: new Date('2026-11-16T00:00:00.000Z') };
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion,
      vault: { status: 'connected', repoId },
      vaultImportLock: lock, vaultActiveDraftWriters: 0,
    });
    await db.collection('vault_drafts').insertOne({
      ownerId, repoId, noteId, revision: 1,
      encrypted: { ciphertext: 'ENCRYPTED_PRIVATE_DRAFT_CONTENT' },
    });
    await db.collection('subjects').insertOne({
      ownerId, slug: randomUUID(), vaultActiveWriters: 1,
    });
    const beforeUser = await db.collection('users').findOne({ googleSub: ownerId });
    const beforeDraft = await db.collection('vault_drafts').findOne({ ownerId, repoId, noteId });
    let githubCalls = 0;
    const report = await inspectVaultImportLockReadOnly(db, {
      ownerId, repoId, sessionVersion, expectedOperationId: operationId,
    }, { now: new Date('2026-11-16T09:30:00.000Z'),
      githubHeadReader: async () => { githubCalls++; return 'a'.repeat(40); },
    });
    assert.equal(report.status, 'MANUAL_OPERATOR_REVIEW_REQUIRED');
    assert.equal(report.ownerSnapshotStable, true);
    assert.equal(report.pendingEncryptedDraftPresent, true);
    assert.equal(report.activeSubjectWriterPresent, true);
    assert.equal(report.githubHeadStable, true);
    assert.equal(report.automaticUnlockAuthorized, false);
    assert.equal(report.operatorUnlockAuthorized, false);
    assert.equal(githubCalls, 2);
    const serialized = JSON.stringify(report);
    for (const privateValue of [
      ownerId, String(repoId), operationId, sessionVersion, noteId,
      'ENCRYPTED_PRIVATE_DRAFT_CONTENT', 'a'.repeat(40),
    ]) assert.equal(serialized.includes(privateValue), false);
    assert.deepEqual(await db.collection('users').findOne({ googleSub: ownerId }), beforeUser);
    assert.deepEqual(await db.collection('vault_drafts').findOne({ ownerId, repoId, noteId }),
      beforeDraft);
    const staleScope = await inspectVaultImportLockReadOnly(db, {
      ownerId, repoId, sessionVersion: randomUUID(), expectedOperationId: operationId,
    }, { githubHeadReader: async () => { throw new Error('must not execute'); } });
    assert.equal(staleScope.status, 'OWNER_OR_REPOSITORY_NOT_VERIFIED');
    assert.equal((await db.collection('users').findOne({ googleSub: ownerId })).vaultImportLock.operationId,
      operationId);
  });
});

test('real MongoDB D3b2b2c2 live exclusive import lock remains intact after operator read', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'lock-inspection-live-' + randomUUID(), repoId = 703;
    const sessionVersion = randomUUID(), operationId = randomUUID();
    const owner = { ownerId, repoId, sessionVersion };
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault: { status: 'connected', repoId },
    });
    let started, done;
    const ready = new Promise((resolve) => { started = resolve; });
    const hold = new Promise((resolve) => { done = resolve; });
    const importWork = withVaultOwnerImportExclusive(db, owner, async () => {
      started();
      await hold;
    }, { operationId });
    try {
      await ready;
      const report = await inspectVaultImportLockReadOnly(db, {
        ...owner, expectedOperationId: operationId,
      }, { githubHeadReader: async () => 'b'.repeat(40) });
      assert.equal(report.lockPresent, true);
      assert.equal(report.expectedOperationMatched, true);
      assert.equal(report.operatorUnlockAuthorized, false);
      assert.equal((await db.collection('users').findOne({ googleSub: ownerId })).vaultImportLock.operationId,
        operationId);
    } finally {
      done();
      await importWork;
    }
    assert.equal((await db.collection('users').findOne({ googleSub: ownerId })).vaultImportLock,
      undefined);
  });
});

test('real MongoDB D3b2b2c3 durable marker survives uncertain GitHub response', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'import-write-uncertain-' + randomUUID(), repoId = 806;
    const sessionVersion = randomUUID(), operationId = randomUUID();
    const scope = { ownerId, repoId, sessionVersion };
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault: { status: 'connected', repoId },
    });
    await assert.rejects(withVaultOwnerImportExclusive(db, scope, async ({
      markGitHubWriteAttempt,
    }) => {
      await markGitHubWriteAttempt('Restore OgeNotes backup ' + 'a'.repeat(64), {
        expectedHead: 'a'.repeat(40), selectedIds: [randomUUID()],
      });
      throw new Error('synthetic ambiguous GitHub response');
    }, { operationId }), (err) =>
      err.status === 503 &&
      err.message === 'vault-import-write-outcome-unconfirmed-lock-retained');
    const current = await db.collection('users').findOne({ googleSub: ownerId });
    assert.equal(current.vaultImportLock.operationId, operationId);
    assert.equal(current.vaultImportLock.state, 'github-write-possible');
    assert.equal(current.vaultImportLock.commitMarker,
      'Restore OgeNotes backup ' + 'a'.repeat(64));
    await assert.rejects(withVaultOwnerImportExclusive(db, scope, async () => {}),
      (err) => err.status === 409);
    await assert.rejects(withVaultOwnerDraftWrite(db, scope, async () => {}),
      (err) => err.status === 409);
  });
});

test('real MongoDB D3b2b2c3 transaction releases ONLY exact prewrite lock and preserves drafts', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'import-prewrite-release-' + randomUUID(), repoId = 807;
    const sessionVersion = randomUUID(), operationId = randomUUID();
    const incidentId = randomUUID(), noteId = randomUUID();
    const start = new Date('2026-11-16T08:00:00.000Z');
    const identity = { ownerId, repoId, sessionVersion, expectedOperationId: operationId };
    const args = { incidentId, startedAt: start.toISOString(),
      maintenanceConfirmed: true, independentReviewConfirmed: true,
      now: new Date('2026-11-16T09:00:00.000Z') };
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion,
      vault: { status: 'connected', repoId },
      vaultImportLock: { operationId, repoId, startedAt: start, state: 'acquired' },
      vaultActiveDraftWriters: 0,
    });
    const protectedBody = 'PRIVATE_ENCRYPTED_DRAFT_NEVER_CLEAR';
    await db.collection('vault_drafts').insertOne({
      ownerId, repoId, noteId, revision: 3,
      encrypted: { ciphertext: protectedBody },
    });
    const result = await releasePreWriteVaultImportLockInStaging(db, identity, args);
    assert.equal(result.status, 'PREWRITE_LOCK_RELEASED');
    assert.equal(result.lockReleased, true);
    assert.equal(result.productionRecoveryAuthorized, false);
    assert.equal((await db.collection('users').findOne({ googleSub: ownerId })).vaultImportLock,
      undefined);
    assert.equal((await db.collection('vault_drafts').findOne({ ownerId, repoId, noteId }))
      .encrypted.ciphertext, protectedBody);
    const audit = await db.collection('vault_import_lock_recovery_audit').findOne({
      ownerId, repoId, operationId,
    });
    assert.equal(audit.incidentId, incidentId);
    assert.equal(audit.recoveryKind, 'pre-github-write-only');
    assert.equal(audit.notesChanged, false);
    assert.equal(audit.encryptedDraftsChanged, false);
    await assert.rejects(releasePreWriteVaultImportLockInStaging(db, identity, args),
      (err) => err.status === 409);
    assert.equal(await db.collection('vault_import_lock_recovery_audit').countDocuments({}), 1);
  });
});

test('real MongoDB D3b2b2c3 refuses attempted/legacy locks and cross-owner releases', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'prewrite-deny-' + randomUUID(), repoId = 808;
    const sessionVersion = randomUUID(), operationId = randomUUID();
    const startedAt = '2026-11-16T08:00:00.000Z';
    const scope = { ownerId, repoId, sessionVersion, expectedOperationId: operationId };
    const opt = { incidentId: randomUUID(), startedAt,
      maintenanceConfirmed: true, independentReviewConfirmed: true,
      now: new Date('2026-11-16T09:00:00.000Z') };
    const users = db.collection('users');
    await users.insertOne({
      googleSub: ownerId, sessionVersion, vault: { status: 'connected', repoId },
      vaultImportLock: { operationId, repoId, startedAt: new Date(startedAt),
        state: 'github-write-possible',
        commitMarker: 'Restore OgeNotes backup ' + 'b'.repeat(64),
        attemptedAt: new Date('2026-11-16T08:01:00.000Z') },
    });
    const denied = [
      scope, { ...scope, sessionVersion: randomUUID() },
      { ...scope, repoId: repoId + 1 },
      { ...scope, expectedOperationId: randomUUID() },
    ];
    for (const identity of denied)
      await assert.rejects(releasePreWriteVaultImportLockInStaging(db, identity, opt),
        (err) => err.status === 409);
    await users.updateOne({ googleSub: ownerId },
      { $unset: { 'vaultImportLock.state': '', 'vaultImportLock.commitMarker': '',
        'vaultImportLock.attemptedAt': '' } });
    await assert.rejects(releasePreWriteVaultImportLockInStaging(db, scope, opt),
      (err) => err.status === 409);
    assert.equal(await db.collection('vault_import_lock_recovery_audit').countDocuments({}), 0);
    assert.equal((await users.findOne({ googleSub: ownerId })).vaultImportLock.operationId, operationId);
  });
});

test('real MongoDB D3b2b2c3 active subject writer rejects manual prewrite release', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'prewrite-subject-' + randomUUID(), repoId = 809;
    const sessionVersion = randomUUID(), operationId = randomUUID();
    const startedAt = '2026-11-16T08:00:00.000Z';
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault: { status: 'connected', repoId },
      vaultImportLock: { operationId, repoId,
        startedAt: new Date(startedAt), state: 'acquired' },
    });
    await db.collection('subjects').insertOne({
      ownerId, slug: randomUUID(), vaultActiveWriters: 1,
    });
    await assert.rejects(releasePreWriteVaultImportLockInStaging(db,
      { ownerId, repoId, sessionVersion, expectedOperationId: operationId }, {
        incidentId: randomUUID(), startedAt,
        maintenanceConfirmed: true, independentReviewConfirmed: true,
        now: new Date('2026-11-16T09:00:00.000Z'),
      }), (err) => err.status === 409);
    assert.equal((await db.collection('users').findOne({ googleSub: ownerId }))
      .vaultImportLock.state, 'acquired');
  });
});

test('real MongoDB D3b2b2c3 audit insertion failure rolls back exact lock release', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'prewrite-audit-failure-' + randomUUID(), repoId = 810;
    const sessionVersion = randomUUID(), operationId = randomUUID();
    const startedAt = '2026-11-16T08:00:00.000Z';
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault: { status: 'connected', repoId },
      vaultImportLock: { operationId, repoId,
        startedAt: new Date(startedAt), state: 'acquired' },
    });
    const broken = { client: db.client, collection(name) {
      if (name !== 'vault_import_lock_recovery_audit') return db.collection(name);
      return { async insertOne() { throw new Error('synthetic-audit-insert-failure'); } };
    } };
    await assert.rejects(releasePreWriteVaultImportLockInStaging(broken,
      { ownerId, repoId, sessionVersion, expectedOperationId: operationId }, {
        incidentId: randomUUID(), startedAt,
        maintenanceConfirmed: true, independentReviewConfirmed: true,
        now: new Date('2026-11-16T09:00:00.000Z'),
      }), /synthetic-audit-insert-failure/);
    assert.equal((await db.collection('users').findOne({ googleSub: ownerId }))
      .vaultImportLock.state, 'acquired');
    assert.equal(await db.collection('vault_import_lock_recovery_audit').countDocuments({}), 0);
  });
});

test('real MongoDB M48 evidence inspection reads only signed metadata and preserves quarantined drafts', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const { createHash } = await import('node:crypto');
    const h = (x) => createHash('sha1').update(x).digest('hex');
    const ownerId = 'import-evidence-' + randomUUID();
    const sessionVersion = randomUUID(), repoId = 866, operationId = randomUUID();
    const noteId = randomUUID();
    const baseHead = h('evidence-base'), nextHead = h('evidence-import');
    const baseTree = h('evidence-base-tree'), nextTree = h('evidence-import-tree');
    const commitMarker = 'Restore OgeNotes backup ' + 'd'.repeat(64);
    const vault = { status: 'connected', repoId, installationId: 56,
      githubAccountId: '88', githubLogin: 'synthetic-owner', repoName: 'ogenotes-vault' };
    const importedLock = {
      operationId, repoId, startedAt: new Date('2026-11-16T08:00:00.000Z'),
      attemptedAt: new Date('2026-11-16T08:01:00.000Z'),
      state: 'github-write-possible', approvedHead: baseHead,
      commitMarker, selectedIds: [noteId],
    };
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault,
      vaultImportLock: importedLock, vaultActiveDraftWriters: 0,
    });
    await db.collection('vault_drafts').insertOne({
      ownerId, repoId, noteId: randomUUID(), revision: 2,
      encrypted: { ciphertext: 'ONLY_ENCRYPTED_DRAFT' },
    });
    const before = await db.collection('users').findOne({ googleSub: ownerId });
    const draftBefore = await db.collection('vault_drafts').findOne({ ownerId });
    const originalBlob = { path: 'README.md', type: 'blob',
      mode: '100644', sha: h('readme') };
    const importedBlob = { path: 'notes/' + noteId + '.json',
      type: 'blob', mode: '100644', sha: h('imported-file') };
    const calls = [];
    const client = { vault: { ...vault }, branch: 'main',
      async call(path, options = {}) {
        calls.push({ path, method: options.method || 'GET' });
        if (path === '/git/ref/heads/main') return { object: { sha: nextHead } };
        if (path === '/git/commits/' + nextHead) return {
          tree: { sha: nextTree }, parents: [{ sha: baseHead }],
          message: commitMarker,
        };
        if (path === '/git/commits/' + baseHead) return { tree: { sha: baseTree } };
        if (path === '/git/trees/' + baseTree + '?recursive=1')
          return { truncated: false, tree: [originalBlob] };
        if (path === '/git/trees/' + nextTree + '?recursive=1')
          return { truncated: false, tree: [originalBlob, importedBlob] };
        throw new Error('Unexpected provider GET');
      },
    };
    const result = await inspectVaultImportAttemptEvidenceReadOnly(db, {
      ownerId, sessionVersion, repoId, expectedOperationId: operationId,
    }, client);
    assert.equal(result.status, 'MATCHING_IMPORT_COMMIT_METADATA_ONLY');
    assert.equal(result.matchingCommitMetadataFound, true);
    assert.equal(result.importedContentVerified, false);
    assert.equal(result.operatorUnlockAuthorized, false);
    assert.ok(calls.every((x) => x.method === 'GET'));
    assert.deepEqual(await db.collection('users').findOne({ googleSub: ownerId }), before);
    assert.deepEqual(await db.collection('vault_drafts').findOne({ ownerId }), draftBefore);
    const serialized = JSON.stringify(result);
    for (const sensitive of [ownerId, operationId, noteId, commitMarker,
      baseHead, nextHead, 'ONLY_ENCRYPTED_DRAFT'])
      assert.equal(serialized.includes(sensitive), false);
    const differentOwner = await inspectVaultImportAttemptEvidenceReadOnly(db, {
      ownerId, sessionVersion: randomUUID(), repoId, expectedOperationId: operationId,
    }, client);
    assert.equal(differentOwner.status, 'OWNER_OR_REPOSITORY_NOT_VERIFIED');
  });
});

test('real MongoDB M49 verifies signed import lock and owner subjects without touching drafts', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ownerId = 'archive-proof-' + randomUUID(), sessionVersion = randomUUID();
    const repoId = 904, subjectId = randomUUID(), noteId = randomUUID();
    const operationId = randomUUID(), sha = 'b'.repeat(40);
    const vault = { status: 'connected', repoId, installationId: 54,
      githubAccountId: '77', githubLogin: 'synthetic-owner', repoName: 'ogenotes-vault' };
    const note = validatedNote({ subjectId, heading: 'PRIVATE HEADING', answer: 'PRIVATE ANSWER' },
      { id: noteId, now: '2026-10-09T00:00:00.000Z' });
    const request = {
      archive: {
        format: 'oge-vault-notes-backup', version: 1,
        scope: 'current-github-notes-only', snapshot: 'a'.repeat(40),
        totalNotes: 1,
        coverage: {
          notes: 'complete-at-snapshot', historicalRevisions: 'not-included',
          quickNotes: 'not-included', airNotes: 'not-included',
          encryptedDrafts: 'not-included', learningProgress: 'not-included',
        },
        notes: [{ ...note, sha: 'c'.repeat(40) }],
      },
      expectedTargetHead: sha, selectedIds: [noteId],
      confirmation: 'IMPORT_SELECTED_NEW_NOTES',
    };
    const commitMarker = approvedVaultImportCommitMessage(
      validateVaultNotesImportApproval(request));
    const lock = {
      operationId, repoId, state: 'github-write-possible',
      approvedHead: sha, commitMarker, selectedIds: [noteId],
      startedAt: new Date('2026-11-16T07:00:00.000Z'),
      attemptedAt: new Date('2026-11-16T07:01:00.000Z'),
    };
    await db.collection('users').insertOne({
      googleSub: ownerId, sessionVersion, vault, vaultImportLock: lock,
    });
    await db.collection('subjects').insertOne({ ownerId, slug: subjectId });
    const draftNoteId = randomUUID(), ciphertext = 'MUST_NOT_BE_EXPOSED';
    await db.collection('vault_drafts').insertOne({
      ownerId, repoId, noteId: draftNoteId,
      encrypted: { ciphertext }, revision: 1,
    });
    const userBefore = await db.collection('users').findOne({ googleSub: ownerId });
    const draftBefore = await db.collection('vault_drafts').findOne({ ownerId });
    const client = { vault: { ...vault }, branch: 'main',
      async call() { throw Error('Injected proven archive reconciler should not call provider'); } };
    const identity = { ownerId, repoId, sessionVersion, expectedOperationId: operationId };
    const evidence = await inspectVaultImportArchiveContentReadOnly(
      db, identity, client, request, { archiveReconciler: async (_c, _r, opts) => {
        assert.equal(await opts.subjectVerifier([subjectId]), true);
        assert.equal(await opts.ownerVerifier(), true);
        return { confirmed: true, importedCount: 1, commitsAfterImport: 0,
          currentNotesUnchanged: 1, currentNotesChanged: 0 };
      } });
    assert.equal(evidence.status, 'ARCHIVE_IMPORT_CONFIRMED_HISTORICALLY');
    assert.equal(evidence.importedContentVerified, true);
    assert.equal(evidence.operatorUnlockAuthorized, false);
    assert.deepEqual(await db.collection('users').findOne({ googleSub: ownerId }), userBefore);
    assert.deepEqual(await db.collection('vault_drafts').findOne({ ownerId }), draftBefore);
    assert.equal(evidence.matchingSelectedDraftPresent, false);
    const serialized = JSON.stringify(evidence);
    for (const secret of [ownerId, operationId, sessionVersion, sha,
      commitMarker, 'PRIVATE ANSWER', ciphertext, noteId])
      assert.equal(serialized.includes(secret), false);
    const wrongSession = await inspectVaultImportArchiveContentReadOnly(
      db, { ...identity, sessionVersion: randomUUID() }, client, request, {
        archiveReconciler: async () => { throw Error('MUST NOT RUN'); },
      });
    assert.equal(wrongSession.status, 'OWNER_OR_REPOSITORY_NOT_VERIFIED');
    const wrongLock = await inspectVaultImportArchiveContentReadOnly(
      db, { ...identity, expectedOperationId: randomUUID() }, client, request, {
        archiveReconciler: async () => { throw Error('MUST NOT RUN'); },
      });
    assert.equal(wrongLock.status, 'ARCHIVE_APPROVAL_OR_IMPORT_LOCK_MISMATCH');
  });
});

test('real MongoDB deletes a connected Oge account while retaining its GitHub repository', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertMany([
      { googleSub: 'owner-A', sessionVersion: epochA,
        vault: { status: 'connected', repoId: 101, installationId: 102 } },
      { googleSub: 'owner-B', sessionVersion: epochB },
    ]);
    await db.collection('notes').insertMany([
      { ownerId: 'owner-A', heading: 'delete' },
      { ownerId: 'owner-B', heading: 'keep' },
    ]);
    await db.collection('vault_files').insertOne({ ownerId: 'owner-A', repoId: 101, noteId: 'saved' });
    await db.collection('vault_file_index_state').insertOne({ ownerId: 'owner-A', repoId: 101, state: 'ready' });
    await db.collection('vault_save_receipts').insertOne({ ownerId: 'owner-A', repoId: 101, noteId: 'saved' });
    await assert.rejects(deleteAccountDataAtomically(db, 'owner-A', epochA), /Vault account deletion is disabled/);
    assert.equal(await db.collection('users').countDocuments({ googleSub: 'owner-A' }), 1);
    assert.deepEqual(await deleteAccountDataAtomically(db, 'owner-A', epochA, { keepGithubRepository: true }), { deleted: true });
    assert.equal(await db.collection('users').countDocuments({ googleSub: 'owner-A' }), 0);
    assert.equal(await db.collection('users').countDocuments({ googleSub: 'owner-B' }), 1);
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'owner-A' }), 0);
    for (const name of ['vault_files', 'vault_file_index_state', 'vault_save_receipts'])
      assert.equal(await db.collection(name).countDocuments({ ownerId: 'owner-A' }), 0);
  });
});

test('real MongoDB blocks GitHub account deletion with standalone unsaved drafts', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    await db.collection('users').insertOne({
      googleSub: 'owner-A', sessionVersion: epochA,
      vault: { status: 'connected', repoId: 101, installationId: 102 },
    });
    await db.collection('vault_standalone_drafts').insertOne({ ownerId: 'owner-A', repoId: 101 });
    await assert.rejects(
      deleteAccountDataAtomically(db, 'owner-A', epochA, { keepGithubRepository: true }),
      /Vault recovery data exists/,
    );
    assert.equal(await db.collection('users').countDocuments({ googleSub: 'owner-A' }), 1);
    assert.equal(await db.collection('vault_standalone_drafts').countDocuments({ ownerId: 'owner-A' }), 1);
  });
});


// Exercise the actual OAuth and MCP handlers against disposable MongoDB,
// with a simulated GitHub Git API for Vault. No production accounts or keys.
const pluginConfig = { origin: 'https://oge.example.com', resource: 'https://oge.example.com/mcp', clientId: 'test-client', redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect' };
async function connectPlugin(db, ownerId, sessionVersion, scopes = ['notes:read', 'notes:write']) {
  const verifier = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
  const code = await issuePluginCode(db, ownerId, sessionVersion, { ...pluginConfig, challenge: pkceChallenge(verifier), scopes });
  const params = new URLSearchParams({ grant_type: 'authorization_code', client_id: pluginConfig.clientId, redirect_uri: pluginConfig.redirectUri, resource: pluginConfig.resource, code, code_verifier: verifier });
  const grant = await exchangePluginCode(db, params, pluginConfig);
  assert.ok(grant?.access_token);
  assert.equal(await exchangePluginCode(db, params, pluginConfig), null);
  return grant.access_token;
}

function pluginCaller(db, token, options = {}) {
  return async (name, args = {}) => {
    const response = await handlePluginMcp(new Request(pluginConfig.resource, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }), {
      config: pluginConfig,
      authenticate: (header) => authenticatePluginToken(db, header, pluginConfig),
      execute: (principal, name, args) => executeOgeNoteTool(db, principal, name, args, options),
    });
    const body = await response.json();
    return { status: response.status, result: body.result?.structuredContent, error: body.result?.isError ? body.result.content[0].text : body.error, meta: body.result?._meta };
  };
}

test('ChatGPT plugin OAuth to MongoDB Notes CRUD enforces owner, revision, scopes and revocation', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const subject = randomUUID(), otherSubject = randomUUID();
    await db.collection('users').insertMany([
      { googleSub: 'plugin-A', sessionVersion: epochA, notesStorage: 'mongodb' },
      { googleSub: 'plugin-B', sessionVersion: epochB, notesStorage: 'mongodb' },
    ]);
    await db.collection('subjects').insertMany([
      { ownerId: 'plugin-A', slug: subject, name: 'Synthetic ML' },
      { ownerId: 'plugin-B', slug: otherSubject, name: 'Private other subject' },
    ]);
    const now = new Date();
    const foreign = await db.collection('notes').insertOne({ ownerId: 'plugin-B', subjectSlug: otherSubject, heading: 'Other owner', answer: 'Private synthetic note', createdAt: now, updatedAt: now });
    const token = await connectPlugin(db, 'plugin-A', epochA);
    const call = pluginCaller(db, token);
    assert.deepEqual((await call('list_subjects')).result.subjects, [{ slug: subject, name: 'Synthetic ML' }]);
    assert.match((await call('get_note', { id: String(foreign.insertedId) })).error, /not found/i);
    assert.match((await call('create_note', { subjectSlug: otherSubject, heading: 'Invalid', answer: 'Cannot write' })).error, /Subject not found/);
    const created = (await call('create_note', { subjectSlug: subject, heading: 'Random forest', answer: 'Initial', tags: ['ML'] })).result;
    assert.ok(created?.id);
    assert.equal((await call('get_note', { id: created.id })).result.answer, 'Initial');
    const list = (await call('list_notes', { subjectSlug: subject })).result;
    assert.equal(list.notes[0].id, created.id);
    assert.equal(Object.hasOwn(list.notes[0], 'answer'), false);
    const changed = (await call('update_note', { id: created.id, version: created.version, heading: 'Random forest', answer: 'Edited' })).result;
    assert.equal(changed.answer, 'Edited');
    assert.deepEqual(changed.tags, ['ml']);
    assert.notEqual(changed.version, created.version);
    assert.match((await call('delete_note', { id: created.id, version: created.version, confirmed: true })).error, /Note changed/);
    assert.equal((await call('delete_note', { id: created.id, version: changed.version, confirmed: false })).error.code, -32602);
    assert.deepEqual((await call('delete_note', { id: created.id, version: changed.version, confirmed: true })).result, { deleted: created.id });
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'plugin-A' }), 0);
    assert.equal(await db.collection('notes').countDocuments({ ownerId: 'plugin-B' }), 1);

    const readOnlyToken = await connectPlugin(db, 'plugin-A', epochA, ['notes:read']);
    assert.equal((await call('list_subjects')).status, 401);
    const readOnly = pluginCaller(db, readOnlyToken);
    const denied = await readOnly('create_note', { subjectSlug: subject, heading: 'Denied', answer: 'No' });
    assert.match(denied.meta['mcp/www_authenticate'][0], /insufficient_scope/);
    const principal = await authenticatePluginToken(db, 'Bearer ' + readOnlyToken, pluginConfig);
    assert.equal(await revokePluginGrant(db, 'plugin-A', epochA), true);
    assert.equal((await readOnly('list_subjects')).status, 401);
    await assert.rejects(executeOgeNoteTool(db, principal, 'list_subjects', {}), /expired or revoked/);
  });
});

async function mongoPluginFixture(db) {
  const ownerId = 'plugin-mongo-' + randomUUID(), subject = randomUUID();
  await db.collection('users').insertOne({ googleSub: ownerId, sessionVersion: epochA, notesStorage: 'mongodb' });
  await db.collection('subjects').insertOne({ ownerId, slug: subject, name: 'Disposable Mongo subject' });
  const token = await connectPlugin(db, ownerId, epochA);
  const call = pluginCaller(db, token);
  const created = await call('create_note', {
    subjectSlug: subject, heading: 'Original heading', answer: 'Original body', tags: ['original'],
  });
  assert.equal(created.error, undefined);
  assert.ok(created.result?.id);
  return { ownerId, subject, call, note: created.result };
}

test('ChatGPT plugin MongoDB stale update preserves the current note and revision history', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ctx = await mongoPluginFixture(db);
    const saved = await ctx.call('update_note', {
      id: ctx.note.id, version: ctx.note.version,
      heading: 'Current heading', answer: 'Current body', tags: ['current'],
    });
    assert.equal(saved.error, undefined);
    assert.notEqual(saved.result.version, ctx.note.version);
    const before = await db.collection('notes').findOne({ ownerId: ctx.ownerId });
    const stale = await ctx.call('update_note', {
      id: ctx.note.id, version: ctx.note.version,
      heading: 'Stale heading', answer: 'Stale body', tags: ['stale'],
    });
    assert.match(stale.error, /Note changed/);
    assert.equal(stale.result, undefined);
    assert.deepEqual(await db.collection('notes').findOne({ ownerId: ctx.ownerId }), before);
    assert.deepEqual((await ctx.call('get_note', { id: ctx.note.id })).result, saved.result);
  });
});

test('ChatGPT plugin MongoDB concurrent updates accept exactly one complete revision', { ...realDatabase, timeout: 20000 }, async () => {
  await isolatedDatabase(async (db) => {
    const ctx = await mongoPluginFixture(db);
    const edits = [
      { heading: 'Writer A heading', answer: 'Writer A body', tags: ['writer-a'] },
      { heading: 'Writer B heading', answer: 'Writer B body', tags: ['writer-b'] },
    ];
    // Both requests carry the same committed revision. Exercise the real
    // driver transaction/conflict behavior without a fake database or writer.
    const results = await Promise.all(edits.map((edit) => ctx.call('update_note', {
      id: ctx.note.id, version: ctx.note.version, ...edit,
    })));
    const winners = results.map((response, index) => ({ response, index }))
      .filter(({ response }) => response.result !== undefined);
    assert.equal(winners.length, 1);
    const winner = winners[0];
    assert.equal(winner.response.error, undefined);
    assert.match(results[1 - winner.index].error, /Note changed/);
    const stored = await db.collection('notes').findOne({ ownerId: ctx.ownerId });
    assert.deepEqual({ heading: stored.heading, answer: stored.answer, tags: stored.tags }, edits[winner.index]);
    assert.equal(stored.revisions.length, 1);
    assert.equal(stored.revisions[0].heading, ctx.note.heading);
    assert.equal(stored.revisions[0].answer, ctx.note.answer);
    assert.equal(stored.updatedAt.toISOString(), winner.response.result.version);
    assert.notEqual(winner.response.result.version, ctx.note.version);
    assert.equal(await db.collection('notes').countDocuments({ ownerId: ctx.ownerId }), 1);
    assert.deepEqual((await ctx.call('get_note', { id: ctx.note.id })).result, winner.response.result);
  });
});

test('ChatGPT plugin MongoDB cross-owner update and delete preserve the foreign note', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const actor = await mongoPluginFixture(db), other = await mongoPluginFixture(db);
    const actorBefore = await db.collection('notes').findOne({ ownerId: actor.ownerId });
    const otherBefore = await db.collection('notes').findOne({ ownerId: other.ownerId });
    for (const [name, args] of [
      ['update_note', { id: other.note.id, version: other.note.version, heading: 'Unauthorized', answer: 'Must not replace', tags: ['forbidden'] }],
      ['delete_note', { id: other.note.id, version: other.note.version, confirmed: true }],
    ]) {
      const result = await actor.call(name, args);
      assert.match(result.error, /not found/i);
      assert.equal(result.result, undefined);
      assert.deepEqual(await db.collection('notes').findOne({ ownerId: other.ownerId }), otherBefore);
      assert.deepEqual(await db.collection('notes').findOne({ ownerId: actor.ownerId }), actorBefore);
      assert.equal(await db.collection('notes').countDocuments({}), 2);
    }
    assert.deepEqual((await other.call('get_note', { id: other.note.id })).result, other.note);
  });
});

test('ChatGPT plugin Vault CRUD commits through Git API, preserves pins and never stores content in MongoDB', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const subject = randomUUID();
    await db.collection('users').insertOne({ googleSub: 'plugin-vault', sessionVersion: epochA, notesStorage: 'github', vault: { status: 'connected', repoId: 12, installationId: 34 } });
    await db.collection('subjects').insertOne({ ownerId: 'plugin-vault', slug: subject, name: 'Synthetic Vault subject' });
    const token = await connectPlugin(db, 'plugin-vault', epochA);
    const f = gitFixture();
    const modes = [];
    const options = {
      env: { OGE_VAULT_MAIN_PREVIEW: 'true', OGE_VAULT_HYBRID_DRAFT_PREVIEW: 'true' },
      createVaultClient: async (actualDb, identity, mode) => {
        assert.equal(actualDb, db);
        assert.deepEqual(identity, { ownerId: 'plugin-vault', sessionVersion: epochA });
        modes.push(mode.readOnly);
        return f.client;
      },
    };
    const call = pluginCaller(db, token, options);
    const created = (await call('create_note', { subjectSlug: subject, heading: 'Vault note', answer: 'Initial' })).result;
    assert.ok(created?.id);
    assert.equal((await call('get_note', { id: created.id })).result.answer, 'Initial');
    assert.equal((await call('list_notes', { subjectSlug: subject })).result.notes[0].id, created.id);
    const { commitVaultNoteBatch } = await import('../lib/oge-vault-batch.js');
    const pinned = (await commitVaultNoteBatch(f.client, [{ action: 'update', id: created.id, sha: created.version, note: { subjectId: subject, heading: 'Vault note', answer: 'Initial', pinned: true } }])).results[0];
    const changed = (await call('update_note', { id: created.id, version: pinned.sha, heading: 'Vault note', answer: 'Edited' })).result;
    assert.equal(changed.answer, 'Edited');
    assert.equal(JSON.parse([...f.getFiles().values()][0].text).pinned, true);
    assert.match((await call('update_note', { id: created.id, version: created.version, heading: 'Stale', answer: 'No' })).error, /Note changed/);
    assert.deepEqual((await call('delete_note', { id: created.id, version: changed.version, confirmed: true })).result, { deleted: created.id });
    assert.equal(f.getFiles().size, 0);
    assert.equal(await db.collection('notes').countDocuments({}), 0);
    assert.ok(modes.includes(true) && modes.includes(false));
    await db.collection('users').updateOne({ googleSub: 'plugin-vault' }, { $set: { 'vault.status': 'disconnected' } });
    assert.match((await call('create_note', { subjectSlug: subject, heading: 'No fallback', answer: 'No' })).error, /No MongoDB fallback/);
    assert.equal(await db.collection('notes').countDocuments({}), 0);
  });
});

async function guardedPluginVault(db) {
  const ownerId = 'plugin-guard-' + randomUUID(), repoId = 12;
  const subject = randomUUID();
  await db.collection('users').insertOne({
    googleSub: ownerId, sessionVersion: epochA, notesStorage: 'github',
    vault: { status: 'connected', repoId, installationId: 34 },
  });
  await db.collection('subjects').insertOne({ ownerId, slug: subject, name: 'Guarded Vault' });
  const token = await connectPlugin(db, ownerId, epochA);
  const f = gitFixture(), writes = [];
  const gitCall = f.client.call.bind(f.client);
  f.client.call = async (path, options = {}) => {
    if (options.method && options.method !== 'GET') writes.push({ path, method: options.method });
    return gitCall(path, options);
  };
  const call = pluginCaller(db, token, {
    env: { OGE_VAULT_MAIN_PREVIEW: 'true', OGE_VAULT_HYBRID_DRAFT_PREVIEW: 'true' },
    createVaultClient: async () => f.client,
  });
  return { ownerId, repoId, subject, scope: { ownerId, repoId, sessionVersion: epochA }, f, writes, call };
}

async function assertPluginVaultWritersReleased(db, ctx) {
  const owner = await db.collection('users').findOne({ googleSub: ctx.ownerId });
  const subject = await db.collection('subjects').findOne({ ownerId: ctx.ownerId, slug: ctx.subject });
  assert.equal(owner.vaultActiveDraftWriters, 0);
  assert.equal(subject.vaultActiveWriters, 0);
}

function encryptedPluginDraft(ctx, note) {
  return {
    ownerId: ctx.ownerId, repoId: ctx.repoId, noteId: note.id,
    revision: 1, isNew: false, status: 'pending',
    encrypted: sealDraft({
      subjectId: ctx.subject, heading: 'Unsaved browser heading', answer: 'Unsaved browser edits',
      tags: [], favorite: false, baseSha: note.version,
    }, 'a'.repeat(64)),
  };
}

test('ChatGPT plugin Vault mutations preserve a retained import lock without Git writes', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ctx = await guardedPluginVault(db);
    const created = (await ctx.call('create_note', { subjectSlug: ctx.subject, heading: 'Original', answer: 'Committed' })).result;
    assert.ok(created?.id);
    await assertPluginVaultWritersReleased(db, ctx);
    const lock = {
      operationId: randomUUID(), repoId: ctx.repoId, state: 'github-write-possible',
      startedAt: new Date(), attemptedAt: new Date(),
      approvedHead: ctx.f.getHead(), selectedIds: [created.id],
    };
    await db.collection('users').updateOne({ googleSub: ctx.ownerId }, { $set: { vaultImportLock: lock } });
    const head = ctx.f.getHead(), files = [...ctx.f.getFiles()];
    ctx.writes.length = 0;
    for (const [name, args] of [
      ['create_note', { subjectSlug: ctx.subject, heading: 'Blocked', answer: 'Must not save' }],
      ['update_note', { id: created.id, version: created.version, heading: 'Blocked', answer: 'Must not replace' }],
      ['delete_note', { id: created.id, version: created.version, confirmed: true }],
    ]) {
      const response = await ctx.call(name, args);
      assert.match(response.error, /import or recovery is in progress/i);
      assert.equal(response.result, undefined);
      assert.deepEqual(ctx.writes, []);
      assert.equal(ctx.f.getHead(), head);
      assert.deepEqual([...ctx.f.getFiles()], files);
      assert.deepEqual((await db.collection('users').findOne({ googleSub: ctx.ownerId })).vaultImportLock, lock);
      await assertPluginVaultWritersReleased(db, ctx);
    }
  });
});

test('ChatGPT plugin Vault update and delete preserve pending encrypted draft bytes', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ctx = await guardedPluginVault(db);
    const created = (await ctx.call('create_note', { subjectSlug: ctx.subject, heading: 'Original', answer: 'Committed' })).result;
    assert.ok(created?.id);
    const { insertedId } = await db.collection('vault_drafts').insertOne(encryptedPluginDraft(ctx, created));
    const draftBefore = await db.collection('vault_drafts').findOne({ _id: insertedId });
    const head = ctx.f.getHead(), files = [...ctx.f.getFiles()];
    ctx.writes.length = 0;
    for (const [name, args] of [
      ['update_note', { id: created.id, version: created.version, heading: 'Changed', answer: 'Must not replace' }],
      ['delete_note', { id: created.id, version: created.version, confirmed: true }],
    ]) {
      const response = await ctx.call(name, args);
      assert.match(response.error, /Unsaved edits exist in Oge/);
      assert.equal(response.result, undefined);
      assert.deepEqual(ctx.writes, []);
      assert.equal(ctx.f.getHead(), head);
      assert.deepEqual([...ctx.f.getFiles()], files);
      assert.deepEqual(await db.collection('vault_drafts').findOne({ _id: insertedId }), draftBefore);
      await assertPluginVaultWritersReleased(db, ctx);
    }
    assert.equal((await ctx.call('get_note', { id: created.id })).result.answer, 'Committed');
  });
});

test('ChatGPT plugin Vault draft guard isolates owner, repository and note', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ctx = await guardedPluginVault(db);
    const created = (await ctx.call('create_note', { subjectSlug: ctx.subject, heading: 'Original', answer: 'Committed' })).result;
    assert.ok(created?.id);
    const draft = encryptedPluginDraft(ctx, created);
    await db.collection('vault_drafts').insertMany([
      { ...draft, ownerId: 'another-owner' },
      { ...draft, repoId: ctx.repoId + 1 },
      { ...draft, noteId: randomUUID() },
    ]);
    const draftsBefore = await db.collection('vault_drafts').find({}).sort({ _id: 1 }).toArray();
    const changed = await ctx.call('update_note', {
      id: created.id, version: created.version, heading: 'Updated', answer: 'Saved change',
    });
    assert.equal(changed.error, undefined);
    assert.equal(changed.result.answer, 'Saved change');
    await assertPluginVaultWritersReleased(db, ctx);
    assert.deepEqual((await ctx.call('delete_note', {
      id: created.id, version: changed.result.version, confirmed: true,
    })).result, { deleted: created.id });
    assert.deepEqual(await db.collection('vault_drafts').find({}).sort({ _id: 1 }).toArray(), draftsBefore);
    await assertPluginVaultWritersReleased(db, ctx);
  });
});

test('ChatGPT plugin Vault write excludes imports and releases owner fences after failure', { ...realDatabase, timeout: 15000 }, async () => {
  await isolatedDatabase(async (db) => {
    const ctx = await guardedPluginVault(db);
    let signalEntered, releaseWrite;
    const entered = new Promise((resolve) => { signalEntered = resolve; });
    const hold = new Promise((resolve) => { releaseWrite = resolve; });
    const gitCall = ctx.f.client.call.bind(ctx.f.client);
    let held = false;
    ctx.f.client.call = async (path, options = {}) => {
      if (!held && path === '/git/trees' && options.method === 'POST') {
        held = true;
        signalEntered();
        await hold;
      }
      return gitCall(path, options);
    };
    const writing = ctx.call('create_note', { subjectSlug: ctx.subject, heading: 'Held write', answer: 'Committed after release' });
    let created;
    try {
      await Promise.race([
        entered,
        writing.then((response) => { throw new Error('Write returned before reaching Git mutation: ' + (response.error || 'unexpected success')); }),
      ]);
      assert.equal((await db.collection('users').findOne({ googleSub: ctx.ownerId })).vaultActiveDraftWriters, 1);
      let importRan = false;
      await assert.rejects(withVaultOwnerImportExclusive(db, ctx.scope, async () => {
        importRan = true;
      }), /active-draft-writers-or-import-locked/);
      assert.equal(importRan, false);
      assert.equal((await db.collection('users').findOne({ googleSub: ctx.ownerId })).vaultImportLock, undefined);
    } finally {
      releaseWrite();
      created = (await writing).result;
    }
    assert.ok(created?.id);
    await assertPluginVaultWritersReleased(db, ctx);
    assert.equal(await withVaultOwnerImportExclusive(db, ctx.scope, async () => 'available'), 'available');

    ctx.writes.length = 0;
    const stale = await ctx.call('update_note', {
      id: created.id, version: '0'.repeat(40), heading: 'Stale', answer: 'Must not replace',
    });
    assert.match(stale.error, /Note changed/);
    assert.deepEqual(ctx.writes, []);
    await assertPluginVaultWritersReleased(db, ctx);

    const head = ctx.f.getHead();
    ctx.f.failRef.value = true;
    const rejected = await ctx.call('update_note', {
      id: created.id, version: created.version, heading: 'Rejected', answer: 'Uncommitted',
    });
    assert.ok(rejected.error);
    assert.equal(rejected.result, undefined);
    assert.equal(ctx.f.getHead(), head);
    await assertPluginVaultWritersReleased(db, ctx);
    assert.equal(await withVaultOwnerImportExclusive(db, ctx.scope, async () => 'available'), 'available');
  });
});

test('ChatGPT subject creation is Vault-only, scoped, normalized, and fenced', realDatabase, async () => {
  await isolatedDatabase(async (db) => {
    const ctx = await guardedPluginVault(db);
    const token = await connectPlugin(db, ctx.ownerId, epochA, ['notes:read', 'subjects:write']);
    const options = {
      env: { OGE_VAULT_MAIN_PREVIEW: 'true', OGE_VAULT_HYBRID_DRAFT_PREVIEW: 'true' },
      createVaultClient: async (_db, credential, flags) => {
        assert.equal(credential.ownerId, ctx.ownerId);
        assert.equal(flags.readOnly, true);
        return ctx.f.client;
      },
    };
    const call = pluginCaller(db, token, options);
    const created = await call('create_subject', { name: '  Plugin   Review  ' });
    assert.equal(created.result?.name, 'Plugin Review');
    assert.ok(created.result?.slug);
    const row = await db.collection('subjects').findOne({ ownerId: ctx.ownerId, slug: created.result.slug });
    assert.equal(row?.name, 'Plugin Review');
    assert.equal((await db.collection('notes').countDocuments({ ownerId: ctx.ownerId })), 0);
    assert.match((await call('create_subject', { name: 'Plugin Review' })).error, /already exists/);
    await db.collection('users').updateOne({ googleSub: ctx.ownerId }, { $set: { vaultImportLock: { state: 'acquired' } } });
    assert.match((await call('create_subject', { name: 'Blocked' })).error, /import or recovery/);
    await db.collection('users').updateOne({ googleSub: ctx.ownerId }, { $unset: { vaultImportLock: '' }, $set: { notesStorage: 'mongodb' } });
    assert.match((await call('create_subject', { name: 'Mongo forbidden' })).error, /only with a connected GitHub Vault/);
    assert.equal(await db.collection('subjects').countDocuments({ ownerId: ctx.ownerId }), 2);
  });
});

test('internal Vault empty-subject retirement is disabled without its own gate', async () => {
  const inaccessible = { collection() { throw Error('Unexpected database access'); } };
  await assert.rejects(retireEmptyVaultSubject(inaccessible, null, null, { env: {} }), /vault-empty-subject-retirement-disabled/);
});

test('internal empty Vault retirement retains recoverable metadata and never writes GitHub', realDatabase, async () => {
  await isolatedDatabase(async db => {
    const ctx = await guardedPluginVault(db);
    const other = randomUUID();
    await db.collection('subjects').insertOne({ ownerId: ctx.ownerId, slug: other, name: 'Keep' });
    const client = { ...ctx.f.client, readOnly: true, vault: { repoId: ctx.repoId, installationId: 34 } };
    const identity = { ownerId: ctx.ownerId, repoId: ctx.repoId, installationId: 34, subjectId: ctx.subject };
    const options = { credential: { sessionVersion: epochA }, confirmed: true, expectedName: 'Guarded Vault',
      env: { OGE_VAULT_MAIN_PREVIEW: 'true', OGE_VAULT_EMPTY_SUBJECT_RETIRE_INTERNAL: 'true' } };
    const result = await retireEmptyVaultSubject(db, client, identity, options);
    assert.equal(result.retired, true);
    assert.equal(result.subjectRetained, true);
    assert.equal(result.githubFilesChanged, false);
    assert.equal(ctx.writes.length, 0);
    const row = await db.collection('subjects').findOne({ ownerId: ctx.ownerId, slug: ctx.subject });
    assert.ok(row.vaultRetiredAt instanceof Date);
    assert.equal(row.vaultDeletionState, 'locked');
    assert.equal(row.vaultDeletionOperationId, result.operationId);
    const job = await db.collection('vault_subject_deletion_jobs').findOne({ operationId: result.operationId });
    assert.equal(job.state, 'metadata-retired');
    assert.equal(job.destructiveEnabled, false);
    assert.equal((await db.collection('users').findOne({ googleSub: ctx.ownerId })).vaultImportLock, undefined);
    assert.ok(await db.collection('subjects').findOne({ ownerId: ctx.ownerId, slug: other }));
    assert.equal((await retireEmptyVaultSubject(db, client, { ...identity, subjectId: other }, { ...options, expectedName: 'Keep' })).reason, 'last-active-subject');
  });
});

test('internal Vault empty retirement blocks actual notes and releases preflight fences', realDatabase, async () => {
  await isolatedDatabase(async db => {
    const ctx = await guardedPluginVault(db);
    await db.collection('subjects').insertOne({ ownerId: ctx.ownerId, slug: randomUUID(), name: 'Keep' });
    const note = (await ctx.call('create_note', { subjectSlug: ctx.subject, heading: 'Keep note', answer: 'Never cascade' })).result;
    assert.ok(note?.id);
    const head = ctx.f.getHead();
    const writes = ctx.writes.length;
    const client = { ...ctx.f.client, readOnly: true, vault: { repoId: ctx.repoId, installationId: 34 } };
    const identity = { ownerId: ctx.ownerId, repoId: ctx.repoId, installationId: 34, subjectId: ctx.subject };
    const options = { credential: { sessionVersion: epochA }, confirmed: true, expectedName: 'Guarded Vault',
      env: { OGE_VAULT_MAIN_PREVIEW: 'true', OGE_VAULT_EMPTY_SUBJECT_RETIRE_INTERNAL: 'true' } };
    const result = await retireEmptyVaultSubject(db, client, identity, options);
    assert.equal(result.retired, false);
    assert.equal(result.reason, 'github-notes-exist');
    assert.equal(result.noteCount, 1);
    assert.equal(ctx.f.getHead(), head);
    assert.equal(ctx.writes.length, writes);
    const row = await db.collection('subjects').findOne({ ownerId: ctx.ownerId, slug: ctx.subject });
    assert.equal(row.vaultRetiredAt, undefined);
    assert.equal(row.vaultDeletionState, undefined);
    assert.equal((await db.collection('users').findOne({ googleSub: ctx.ownerId })).vaultImportLock, undefined);
    assert.equal((await ctx.call('get_note', { id: note.id })).result.version, note.version);
  });
});

test('internal Vault empty retirement rejects linked subjects, changed heads and pending drafts', realDatabase, async () => {
  await isolatedDatabase(async db => {
    const ctx = await guardedPluginVault(db);
    await db.collection('subjects').insertOne({ ownerId: ctx.ownerId, slug: randomUUID(), name: 'Keep' });
    const client = { ...ctx.f.client, readOnly: true, vault: { repoId: ctx.repoId, installationId: 34 } };
    const identity = { ownerId: ctx.ownerId, repoId: ctx.repoId, installationId: 34, subjectId: ctx.subject };
    const options = { credential: { sessionVersion: epochA }, confirmed: true, expectedName: 'Guarded Vault',
      env: { OGE_VAULT_MAIN_PREVIEW: 'true', OGE_VAULT_EMPTY_SUBJECT_RETIRE_INTERNAL: 'true' } };
    await db.collection('learningTracks').insertOne({ ownerId: ctx.ownerId, subjectSlug: ctx.subject });
    assert.equal((await retireEmptyVaultSubject(db, client, identity, options)).reason, 'subject-linked-to-learning-track');
    await db.collection('learningTracks').deleteMany({ ownerId: ctx.ownerId });
    await db.collection('vault_drafts').insertOne({ ownerId: ctx.ownerId, repoId: ctx.repoId, noteId: randomUUID() });
    assert.equal((await retireEmptyVaultSubject(db, client, identity, options)).reason, 'pending-vault-drafts');
    await db.collection('vault_drafts').deleteMany({ ownerId: ctx.ownerId });
    assert.equal((await retireEmptyVaultSubject(db, client, identity, { ...options, planner: async () => ({
      ready: true, advisoryOnly: true, snapshot: 'a'.repeat(40), files: [],
    }) })).reason, 'github-head-changed');
    const row = await db.collection('subjects').findOne({ ownerId: ctx.ownerId, slug: ctx.subject });
    assert.equal(row.vaultRetiredAt, undefined);
    assert.equal(row.vaultDeletionState, undefined);
    assert.equal(ctx.writes.length, 0);
  });
});

test('MCP empty-subject deletion is opt-in, independently consented and restorable', realDatabase, async () => {
  await isolatedDatabase(async db => {
    const ctx = await guardedPluginVault(db);
    const other = randomUUID();
    await db.collection('subjects').insertOne({ ownerId: ctx.ownerId, slug: other, name: 'Keep' });
    const client = { ...ctx.f.client, readOnly: true, vault: { repoId: ctx.repoId, installationId: 34 } };
    const token = await connectPlugin(db, ctx.ownerId, epochA, ['notes:read', 'notes:write', 'subjects:write', 'subjects:delete']);
    const env = { OGE_VAULT_MAIN_PREVIEW: 'true', OGE_CHATGPT_VAULT_EMPTY_SUBJECT_DELETE: 'true' };
    const createVaultClient = async () => client;
    const call = pluginCaller(db, token, { env, createVaultClient });
    const off = pluginCaller(db, token, { env: { OGE_VAULT_MAIN_PREVIEW: 'true' }, createVaultClient });
    const args = { subjectSlug: ctx.subject, name: 'Guarded Vault', confirmed: true };
    assert.match((await off('delete_subject', args)).error, /not enabled/);
    const deleted = await call('delete_subject', args);
    assert.equal(deleted.result?.deleted, ctx.subject);
    assert.equal(deleted.result?.recoverable, true);
    const visible = (await call('list_subjects')).result;
    assert.deepEqual(visible.subjects.map(s => s.slug), [other]);
    assert.deepEqual(visible.retiredSubjects.map(s => s.slug), [ctx.subject]);
    const row = await db.collection('subjects').findOne({ ownerId: ctx.ownerId, slug: ctx.subject });
    await assert.rejects(restoreRetiredEmptyVaultSubject(db, {
      ownerId: ctx.ownerId, subjectId: ctx.subject, operationId: randomUUID(),
    }, { credential: { sessionVersion: epochA }, env, createVaultClient }), /restore-conflict/);
    assert.equal((await restoreRetiredEmptyVaultSubject(db, {
      ownerId: ctx.ownerId, subjectId: ctx.subject, operationId: row.vaultDeletionOperationId,
    }, { credential: { sessionVersion: epochA }, env, createVaultClient })).restored, ctx.subject);
    const restored = (await call('list_subjects')).result;
    assert.equal(restored.subjects.length, 2);
    assert.equal(restored.retiredSubjects, undefined);
    assert.equal(ctx.writes.length, 0);
  });
});

test('MCP subject retirement rejects a grant revoked during the fresh GitHub scan', realDatabase, async () => {
  await isolatedDatabase(async db => {
    const ctx = await guardedPluginVault(db);
    await db.collection('subjects').insertOne({ ownerId: ctx.ownerId, slug: randomUUID(), name: 'Keep' });
    const token = await connectPlugin(db, ctx.ownerId, epochA, ['notes:read', 'subjects:delete']);
    let revoked = false;
    const client = { ...ctx.f.client, readOnly: true, vault: { repoId: ctx.repoId, installationId: 34 },
      async call(path, options) {
        if (!revoked) { revoked = true; await revokePluginGrant(db, ctx.ownerId, epochA); }
        return ctx.f.client.call(path, options);
      } };
    const call = pluginCaller(db, token, {
      env: { OGE_VAULT_MAIN_PREVIEW: 'true', OGE_CHATGPT_VAULT_EMPTY_SUBJECT_DELETE: 'true' },
      createVaultClient: async () => client,
    });
    const result = await call('delete_subject', { subjectSlug: ctx.subject, name: 'Guarded Vault', confirmed: true });
    assert.equal(result.result, undefined);
    assert.ok(result.error);
    const row = await db.collection('subjects').findOne({ ownerId: ctx.ownerId, slug: ctx.subject });
    assert.equal(row.vaultRetiredAt, undefined);
    assert.equal(row.vaultDeletionState, undefined);
    assert.equal(ctx.writes.length, 0);
  });
});

test('real MongoDB picker projects one subject page and verifies a selected note outside that page', realDatabase, async () => {
  const { indexedSubjectNotes } = await import('../lib/note-picker-index.js');
  const { cachePickerTitles } = await import('../lib/note-picker-titles.js');
  await isolatedDatabase(async db => {
    const owner = 'picker-user', repoId = 17, subject = randomUUID(), head = 'a'.repeat(40);
    const client = { vault: { repoId }, branch: 'main', call: async path => {
      assert.equal(path, '/git/ref/heads/main');
      return { object: { sha: head } };
    } };
    const notes = Array.from({ length: 9 }, (_, i) => ({ id: randomUUID(), subjectId: subject,
      sha: i.toString(16).padStart(40, '0'), heading: 'Note ' + i, updatedAt: new Date().toISOString() }));
    await cachePickerTitles(db, owner, repoId, notes);
    await db.collection('notePickerManifests').insertOne({ _id: JSON.stringify([owner, repoId]), head, orderVersion: 2,
      subjects: { [subject]: notes.map(note => ({ id: note.id, version: note.sha })) } });
    const page = await indexedSubjectNotes(db, client, owner, subject, 5, notes[0].id);
    assert.deepEqual(page.notes.map(note => note.id), notes.slice(5).map(note => note.id));
    assert.equal(page.hasMore, false);
    assert.equal(page.selectedExists, true);
    const missing = await indexedSubjectNotes(db, client, owner, randomUUID(), 0, notes[0].id);
    assert.equal(missing.selectedExists, false);
    assert.deepEqual(missing.notes, []);
  });
});

test('Android grant is single-use and reflects desktop setup and account revocation', realDatabase, async () => {
  const { issueGrant, exchangeGrant, readAndroidProfile, tokenFilter } = await import('../lib/android-session.js');
  const { newAuthorizationCode, verifierChallenge } = await import('../lib/extension-authorization.js');
  await isolatedDatabase(async db => {
    const owner = { googleSub: 'android-owner', sessionVersion: epochA };
    const users = db.collection('users');
    await users.insertOne({ ...owner, notesStorage: 'github', email: 'student@example.invalid' });
    const verifier = newAuthorizationCode();
    const code = await issueGrant(db, { user: { id: owner.googleSub, authProvider: 'google', sessionVersion: epochA },
      expires: new Date(Date.now() + 600000).toISOString() }, verifierChallenge(verifier));
    assert.equal(await exchangeGrant(db, code, newAuthorizationCode()), null);
    const results = await Promise.all([exchangeGrant(db, code, verifier), exchangeGrant(db, code, verifier)]);
    const tokens = results.filter(Boolean);
    assert.equal(tokens.length, 1);
    const profile = () => readAndroidProfile(db, tokenFilter('Bearer ' + tokens[0]));
    assert.equal((await profile()).setupRequired, true);
    await users.updateOne(owner, { $set: { onboardingComplete: true, 'vault.repoId': 17 } });
    assert.equal((await profile()).setupRequired, false);
    await users.updateOne(owner, { $set: { sessionVersion: epochB } });
    assert.equal(await profile(), null);
  });
});

test('Android module toggles preserve desktop choices and concurrent changes', realDatabase, async () => {
  const { moduleUpdate, mobileModuleChoices } = await import('../lib/android-modules.js');
  await isolatedDatabase(async db => {
    const users = db.collection('users');
    const { insertedId } = await users.insertOne({});
    const owner = { _id: insertedId };
    await Promise.all(['notes', 'calendar', 'news'].map(id => users.updateOne(owner, moduleUpdate(id, false))));
    const user = await users.findOne(owner);
    const choices = mobileModuleChoices(user);
    assert.equal(choices.notes, false);
    assert.equal(choices.calendar, false);
    assert.equal(choices.news, false);
    assert.equal(choices.dictionary, true);
    assert.ok(user.homeModules.includes('revision'));
    await users.updateOne(owner, { $set: { homeModules: [] } });
    await users.updateOne(owner, moduleUpdate('notes', true));
    assert.deepEqual((await users.findOne(owner)).homeModules, ['notes']);
    assert.equal(moduleUpdate('backup', false), null);
  });
});
