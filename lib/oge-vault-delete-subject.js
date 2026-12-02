import { randomUUID } from 'node:crypto';
import { ownerMutationFilter } from './active-owner-mutation.js';
import { withAtomicBackupImport } from './atomic-backup-import.js';
import { withVaultOwnerImportExclusive } from './oge-vault-import-fence.js';
import { executeLockedVaultSubjectGitHubDeletion } from './oge-vault-subject-delete-executor.js';
import { reconcileVaultSubjectGitHubDeletion } from './oge-vault-subject-delete-reconcile.js';
import { planVaultSubjectDeletion } from './oge-vault-subject-deletion-plan.js';
import { VaultGitHubError } from './oge-vault-github.js';

const purpose = 'web-subject-deletion';
const conflict = reason => new VaultGitHubError(reason, 409);

export async function deleteVaultSubject(db, client, { ownerId, subjectId, expectedName, credential }, {
  execute = executeLockedVaultSubjectGitHubDeletion,
  reconcile = reconcileVaultSubjectGitHubDeletion,
  plan = planVaultSubjectDeletion,
} = {}) {
  const { repoId, installationId } = client.vault;
  const owner = { ownerId, repoId, ...credential };
  const identity = { ownerId, repoId, subjectId };
  const subjects = db.collection('subjects');
  const jobs = db.collection('vault_subject_deletion_jobs');
  const users = db.collection('users');
  const subjectKey = { ownerId, slug: subjectId };
  const requestId = randomUUID();

  function lockedSubject(operationId) {
    return { ...subjectKey, name: expectedName, vaultDeletionState: 'locked',
      vaultDeletionOperationId: operationId, vaultActiveWriters: 0,
      vaultRetiredAt: { $exists: false } };
  }

  function transaction(work) {
    return withAtomicBackupImport(db, async session => {
      const account = await users.updateOne({
        ...ownerMutationFilter(ownerId, credential), 'vault.status': 'connected',
        'vault.repoId': repoId, 'vault.installationId': installationId,
        'vaultImportLock.operationId': requestId, 'vaultImportLock.state': 'acquired',
      }, { $set: { updatedAt: new Date() } }, { session });
      if (account.matchedCount !== 1) throw conflict('vault-account-changed');
      return work(session);
    });
  }

  async function requireOtherSubject(session) {
    const another = await subjects.findOne({
      ownerId, slug: { $ne: subjectId }, vaultRetiredAt: { $exists: false },
      vaultDeletionState: { $ne: 'locked' },
    }, { session, projection: { _id: 1 } });
    if (!another) throw conflict('last-active-subject');
  }

  // Keep the owner fence while coordinating this request. The durable subject
  // lock and journal protect this subject across requests after a failed write.
  return withVaultOwnerImportExclusive(db, owner, async () => {
    const receipt = await transaction(async session => {
      const subject = await subjects.findOne({ ...subjectKey, name: expectedName }, { session });
      if (!subject) throw conflict('subject-not-found-or-changed');
      if (subject.vaultDeletionState === 'locked') {
        const existing = await jobs.findOne({
          ...identity, operationId: subject.vaultDeletionOperationId, purpose, destructiveEnabled: true,
        }, { session });
        if (!existing || !['commit-authorized', 'commit-intent', 'github-confirmed', 'metadata-retired'].includes(existing.state))
          throw conflict('subject-locked-or-active');
        return existing;
      }
      await requireOtherSubject(session);
      const drafts = await db.collection('vault_drafts').countDocuments({ ownerId, repoId }, { limit: 1, session });
      if (drafts) throw conflict('pending-vault-drafts');
      const now = new Date();
      const lock = await subjects.updateOne({
        ...subjectKey, name: expectedName, vaultDeletionState: { $ne: 'locked' },
        vaultRetiredAt: { $exists: false },
        $or: [{ vaultActiveWriters: 0 }, { vaultActiveWriters: { $exists: false } }],
      }, { $set: { vaultDeletionState: 'locked', vaultDeletionOperationId: requestId,
        vaultActiveWriters: 0, vaultDeletionLockedAt: now } }, { session });
      if (lock.matchedCount !== 1) throw conflict('subject-locked-or-active');
      const job = { ...identity, operationId: requestId, purpose, destructiveEnabled: true,
        state: 'commit-authorized', createdAt: now, updatedAt: now };
      await jobs.insertOne(job, { session });
      return job;
    });

    const jobKey = { ...identity, operationId: receipt.operationId, purpose, destructiveEnabled: true };
    const resultFor = job => ({ deleted: subjectId, notesDeleted: job.deletedFileCount + (job.legacyNotesDeleted ?? 0) });
    if (receipt.state === 'metadata-retired') return resultFor(receipt);

    if (receipt.state === 'commit-authorized') {
      try {
        await execute(db, client, identity, receipt.operationId);
      } catch (error) {
        // The executor records commit-intent before moving the GitHub ref.
        // Releasing a still-authorized job cannot release an ambiguous write.
        await transaction(async session => {
          const released = await jobs.updateOne({ ...jobKey, state: 'commit-authorized' },
            { $set: { state: 'released', updatedAt: new Date() } }, { session });
          if (released.matchedCount !== 1) return;
          const unlocked = await subjects.updateOne(lockedSubject(receipt.operationId), {
            $unset: { vaultDeletionState: '', vaultDeletionOperationId: '', vaultDeletionLockedAt: '' },
          }, { session });
          if (unlocked.matchedCount !== 1) throw conflict('vault-subject-deletion-lock-lost');
        });
        throw error;
      }
    } else if (receipt.state === 'commit-intent') {
      const outcome = await reconcile(db, client, identity, receipt.operationId);
      if (!outcome.confirmed) throw conflict('vault-deletion-commit-unconfirmed');
    }

    const confirmed = await jobs.findOne({ ...jobKey, state: 'github-confirmed' });
    if (!confirmed) throw conflict('vault-deletion-commit-unconfirmed');
    const current = await client.call('/git/ref/heads/' + encodeURIComponent(client.branch));
    if (current?.object?.sha !== confirmed.targetCommitSha) {
      const inventory = await plan(client, db.collection('vault_drafts'), identity);
      if (!inventory?.ready || inventory.files?.length !== 0)
        throw conflict('vault-deletion-commit-unconfirmed');
    }

    return transaction(async session => {
      const job = await jobs.findOne({ ...jobKey, state: 'github-confirmed' }, { session });
      if (!job) throw conflict('vault-deletion-commit-unconfirmed');
      await requireOtherSubject(session);
      const now = new Date();
      const retired = await subjects.updateOne(lockedSubject(receipt.operationId),
        { $set: { vaultRetiredAt: now, vaultRetiredRepoId: repoId } }, { session });
      if (retired.matchedCount !== 1) throw conflict('vault-subject-deletion-lock-lost');
      const legacy = await db.collection('notes').deleteMany({ ownerId, subjectSlug: subjectId }, { session });
      await db.collection('vault_files').deleteMany({ ...identity }, { session });
      await db.collection('learningTracks').updateMany({ ownerId, subjectSlug: subjectId },
        { $set: { subjectSlug: null, updatedAt: now } }, { session });
      const completed = await jobs.updateOne({ ...jobKey, state: 'github-confirmed' },
        { $set: { state: 'metadata-retired', legacyNotesDeleted: legacy.deletedCount,
          metadataRetiredAt: now, updatedAt: now } }, { session });
      if (completed.matchedCount !== 1) throw conflict('vault-subject-deletion-job-conflict');
      return resultFor({ ...job, legacyNotesDeleted: legacy.deletedCount });
    });
  }, { operationId: requestId });
}
