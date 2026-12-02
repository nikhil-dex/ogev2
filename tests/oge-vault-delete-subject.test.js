import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { deleteVaultSubject } from '../lib/oge-vault-delete-subject.js';

const ownerId = 'subject-owner';
const subjectId = randomUUID();
const other = randomUUID();
const request = { ownerId, subjectId, expectedName: 'Linux', credential: { sessionVersion: 0 } };
const target = 'a'.repeat(40);

const read = (row, field) => field.split('.').reduce((value, key) => value?.[key], row);
function matches(row, filter) {
  return Object.entries(filter).every(([field, expected]) => {
    if (field === '$and') return expected.every(part => matches(row, part));
    if (field === '$or') return expected.some(part => matches(row, part));
    const value = read(row, field);
    if (expected && typeof expected === 'object') {
      if ('$exists' in expected) return (value !== undefined) === expected.$exists;
      if ('$ne' in expected) return value !== expected.$ne;
    }
    return value === expected;
  });
}

function fixture() {
  const rows = {
    users: [{ googleSub: ownerId, vault: { status: 'connected', repoId: 1, installationId: 2 } }],
    subjects: [{ ownerId, slug: subjectId, name: 'Linux' }, { ownerId, slug: other, name: 'DSA' }],
    notes: [{ ownerId, subjectSlug: subjectId }, { ownerId, subjectSlug: other },
      { ownerId: 'another-owner', subjectSlug: subjectId }],
    vault_files: [{ ownerId, repoId: 1, subjectId }, { ownerId, repoId: 2, subjectId }],
    learningTracks: [{ ownerId, subjectSlug: subjectId }],
    vault_subject_deletion_jobs: [],
    vault_drafts: [],
  };
  const db = {
    client: { startSession: () => ({ withTransaction: async work => work(), endSession: async () => {} }) },
    collection(name) {
      const matched = filter => rows[name].filter(row => matches(row, filter));
      const change = (row, update) => {
        Object.assign(row, update.$set);
        for (const field of Object.keys(update.$unset ?? {})) delete row[field];
      };
      return {
        findOne: async filter => structuredClone(matched(filter)[0] ?? null),
        countDocuments: async filter => matched(filter).length,
        updateOne: async (filter, update) => {
          const row = matched(filter)[0];
          if (!row) return { matchedCount: 0 };
          change(row, update);
          return { matchedCount: 1 };
        },
        updateMany: async (filter, update) => {
          const found = matched(filter);
          for (const row of found) change(row, update);
          return { matchedCount: found.length };
        },
        insertOne: async row => { rows[name].push(structuredClone(row)); },
        deleteMany: async filter => {
          const found = matched(filter);
          rows[name] = rows[name].filter(row => !found.includes(row));
          return { deletedCount: found.length };
        },
      };
    },
  };
  const client = { vault: { repoId: 1, installationId: 2 }, branch: 'main', readOnly: false,
    call: async () => ({ object: { sha: target } }) };
  return { rows, db, client };
}

test('confirmed subject deletion clears only scoped notes and metadata and is idempotent', async () => {
  const { db, client, rows } = fixture();
  let executions = 0;
  const execute = async (_db, _client, identity, operationId) => {
    executions += 1;
    assert.deepEqual(identity, { ownerId, repoId: 1, subjectId });
    assert.equal(rows.subjects[0].vaultDeletionOperationId, operationId);
    assert.equal(rows.notes.length, 3);
    Object.assign(rows.vault_subject_deletion_jobs[0],
      { state: 'github-confirmed', targetCommitSha: target, deletedFileCount: 2 });
  };
  const expected = { deleted: subjectId, notesDeleted: 3 };
  assert.deepEqual(await deleteVaultSubject(db, client, request, { execute }), expected);
  assert.deepEqual(await deleteVaultSubject(db, client, request, { execute }), expected);
  assert.equal(executions, 1);
  assert.ok(rows.subjects[0].vaultRetiredAt);
  assert.equal(rows.subjects[1].vaultRetiredAt, undefined);
  assert.deepEqual(rows.notes, [{ ownerId, subjectSlug: other },
    { ownerId: 'another-owner', subjectSlug: subjectId }]);
  assert.deepEqual(rows.vault_files, [{ ownerId, repoId: 2, subjectId }]);
  assert.equal(rows.learningTracks[0].subjectSlug, null);
  assert.equal(rows.users[0].vaultImportLock, undefined);
});

test('an uncertain GitHub write retains the subject lock and a retry only reconciles', async () => {
  const { db, client, rows } = fixture();
  const execute = async () => {
    rows.vault_subject_deletion_jobs[0].state = 'commit-intent';
    throw new Error('unconfirmed');
  };
  await assert.rejects(deleteVaultSubject(db, client, request, { execute }), /unconfirmed/);
  assert.equal(rows.subjects[0].vaultDeletionState, 'locked');
  assert.equal(rows.notes.length, 3);
  const reconcile = async (_db, _client, _identity, operationId) => {
    assert.equal(operationId, rows.subjects[0].vaultDeletionOperationId);
    Object.assign(rows.vault_subject_deletion_jobs[0],
      { state: 'github-confirmed', targetCommitSha: target, deletedFileCount: 2 });
    return { confirmed: true };
  };
  const retryWrite = async () => { assert.fail('retry must not write to GitHub'); };
  assert.deepEqual(await deleteVaultSubject(db, client, request, { execute: retryWrite, reconcile }),
    { deleted: subjectId, notesDeleted: 3 });
});

test('a pre-commit failure releases the subject without deleting any notes', async () => {
  const { db, client, rows } = fixture();
  const execute = async () => { throw new Error('snapshot changed'); };
  await assert.rejects(deleteVaultSubject(db, client, request, { execute }), /snapshot changed/);
  assert.equal(rows.subjects[0].vaultDeletionState, undefined);
  assert.equal(rows.vault_subject_deletion_jobs[0].state, 'released');
  assert.equal(rows.notes.length, 3);
});
