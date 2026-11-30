import { withActiveOwnerMutation, ownerMutationFilter } from './active-owner-mutation.js';
import { getVaultNoteClient } from './oge-vault-notes.js';
import { vaultNotesAvailable } from './oge-vault-workspace-routing.js';
import { VaultGitHubError } from './oge-vault-github.js';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const deny = () => new VaultGitHubError('vault-subject-restore-conflict', 409);

// Restore only a confirmed empty-subject retirement receipt. This is not a
// general recovery unlock, even if the subject is locked and empty.
export async function restoreRetiredEmptyVaultSubject(db, identity, {
  credential, env = process.env, createVaultClient = getVaultNoteClient,
} = {}) {
  const { ownerId, subjectId, operationId } = identity || {};
  if (typeof ownerId !== 'string' || !ownerId ||
      typeof subjectId !== 'string' || !UUID.test(subjectId) ||
      typeof operationId !== 'string' || !UUID.test(operationId))
    throw new TypeError('Exact retired subject identity required');
  const slug = subjectId.toLowerCase();
  const filter = ownerMutationFilter(ownerId, credential);
  const account = await db.collection('users').findOne(filter);
  if (!vaultNotesAvailable(account, env) || account.vaultImportLock) throw deny();
  const { repoId, installationId } = account.vault;
  const client = await createVaultClient(db, { ownerId, sessionVersion: credential.sessionVersion }, { env, readOnly: true });
  if (client?.readOnly !== true || client.vault?.repoId !== repoId ||
      client.vault.installationId !== installationId) throw deny();

  return withActiveOwnerMutation(db, ownerId, async session => {
    const live = await db.collection('users').findOne(filter, { session });
    if (!vaultNotesAvailable(live, env) || live.vaultImportLock ||
        live.vault.repoId !== repoId || live.vault.installationId !== installationId) throw deny();
    const subjects = db.collection('subjects');
    const jobs = db.collection('vault_subject_deletion_jobs');
    const jobFilter = { ownerId, repoId, subjectId: slug, operationId,
      purpose: 'empty-retirement', state: 'metadata-retired',
      destructiveEnabled: false, fileCount: 0 };
    const job = await jobs.findOne(jobFilter, { session });
    if (!job) throw deny();
    const restored = await subjects.updateOne({
      ownerId, slug, vaultRetiredRepoId: repoId, vaultRetiredAt: { $type: 'date' },
      vaultDeletionState: 'locked', vaultDeletionOperationId: operationId,
      $or: [{ vaultActiveWriters: 0 }, { vaultActiveWriters: { $exists: false } }],
    }, { $unset: { vaultRetiredAt: '', vaultRetiredRepoId: '',
      vaultDeletionState: '', vaultDeletionOperationId: '', vaultDeletionLockedAt: '' },
      $set: { updatedAt: new Date() } }, { session });
    if (restored.matchedCount !== 1) throw deny();
    const receipt = await jobs.updateOne(jobFilter,
      { $set: { state: 'metadata-restored', restoredAt: new Date(), updatedAt: new Date() } }, { session });
    if (receipt.matchedCount !== 1) throw deny();
    return { restored: slug };
  }, credential);
}
