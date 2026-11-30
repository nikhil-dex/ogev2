import { randomUUID } from 'node:crypto';
import { withAtomicBackupImport } from './atomic-backup-import.js';
import { ownerMutationFilter } from './active-owner-mutation.js';
import { withVaultOwnerImportExclusive } from './oge-vault-import-fence.js';
import { lockEmptyVaultSubject, releaseVaultSubjectPreflight } from './oge-vault-subject-fence.js';
import { planVaultSubjectDeletion } from './oge-vault-subject-deletion-plan.js';
import { vaultNotesAvailable } from './oge-vault-workspace-routing.js';
import { VaultGitHubError } from './oge-vault-github.js';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SHA = /^[a-f0-9]{40}$/i;
const blocked = reason => ({ retired: false, reason });
const deny = reason => new VaultGitHubError(reason, 409);

/**
 * Disabled by default, EMPTY subject retirement only.
 * This deliberately retains the metadata row and permanent writer fence.
 * It never deletes GitHub files, legacy notes, drafts, or subject metadata.
 * The MCP entrypoint has its own rollout flag and live deletion grant.
 * The retained row prevents orphaned metadata; restore uses the exact
 * retirement journal. No GitHub content is destroyed by this operation.
 */
export async function retireEmptyVaultSubject(db, client, identity, {
  credential, grantHash, confirmed = false, expectedName, operationId = randomUUID(),
  env = process.env, planner = planVaultSubjectDeletion,
} = {}) {
  const viaMcp = grantHash !== undefined;
  if (viaMcp ? env.OGE_CHATGPT_VAULT_EMPTY_SUBJECT_DELETE !== 'true' :
      env.OGE_VAULT_EMPTY_SUBJECT_RETIRE_INTERNAL !== 'true')
    throw new VaultGitHubError('vault-empty-subject-retirement-disabled', 403);
  if (viaMcp && (typeof grantHash !== 'string' || !/^[a-f0-9]{64}$/.test(grantHash)))
    throw new TypeError('Verified deletion grant required');
  const { ownerId, repoId, installationId, subjectId } = identity || {};
  if (typeof ownerId !== 'string' || !ownerId ||
      !Number.isSafeInteger(repoId) || repoId < 1 ||
      !Number.isSafeInteger(installationId) || installationId < 1 ||
      typeof subjectId !== 'string' || !UUID.test(subjectId) ||
      typeof operationId !== 'string' || !UUID.test(operationId) ||
      confirmed !== true || typeof expectedName !== 'string' ||
      !expectedName.trim() || expectedName.length > 60 ||
      client?.readOnly !== true || client?.vault?.repoId !== repoId ||
      client.vault.installationId !== installationId)
    throw new TypeError('Exact confirmed empty Vault subject scope required');
  const slug = subjectId.toLowerCase();
  const owner = { ownerId, repoId, sessionVersion: credential?.sessionVersion };
  const accountFilter = () => ({ ...ownerMutationFilter(ownerId, { sessionVersion: owner.sessionVersion }),
    ...(viaMcp ? { 'ogePluginGrant.hash': grantHash, 'ogePluginGrant.expiresAt': { $gt: new Date() },
      'ogePluginGrant.scopes': 'subjects:delete' } : {}) });
  const key = { ownerId, repoId, subjectId: slug, operationId };
  const subjects = db.collection('subjects');
  const users = db.collection('users');
  const jobs = db.collection('vault_subject_deletion_jobs');
  const subjectFilter = { ownerId, slug };
  const ownedLock = {
    ...subjectFilter, name: expectedName, vaultDeletionState: 'locked',
    vaultDeletionOperationId: operationId,
    vaultRetiredAt: { $exists: false },
    $or: [{ vaultActiveWriters: 0 }, { vaultActiveWriters: { $exists: false } }],
  };
  const accountMatches = row => vaultNotesAvailable(row, env) &&
    row.vault.repoId === repoId && row.vault.installationId === installationId;

  async function metadataBlockers(session) {
    const options = { limit: 1, ...(session ? { session } : {}) };
    if (await db.collection('vault_drafts').countDocuments({ ownerId, repoId }, options))
      return 'pending-vault-drafts';
    if (await db.collection('notes').countDocuments({ ownerId, subjectSlug: slug }, options))
      return 'legacy-notes-present';
    if (await db.collection('vault_files').countDocuments({ ownerId, repoId, subjectId: slug }, options))
      return 'file-index-not-reconciled';
    if (await db.collection('learningTracks').countDocuments({ ownerId, subjectSlug: slug }, options))
      return 'subject-linked-to-learning-track';
    if (!await subjects.countDocuments({
      ownerId, slug: { $ne: slug }, vaultRetiredAt: { $exists: false },
      vaultDeletionState: { $ne: 'locked' },
    }, options)) return 'last-active-subject';
    return null;
  }

  async function transition(from, to, fields = {}, session) {
    const result = await jobs.updateOne({ ...key, state: from, purpose: 'empty-retirement' },
      { $set: { state: to, updatedAt: new Date(), ...fields } }, session ? { session } : {});
    if (result.matchedCount !== 1) throw deny('vault-empty-retirement-journal-conflict');
  }

  // Reuse the existing exclusive owner fence; no GitHub write is possible.
  // The exclusive lock also excludes all participating draft/import writers.
  return withVaultOwnerImportExclusive(db, owner, async () => {
    const account = await users.findOne(accountFilter());
    if (!accountMatches(account)) return blocked('vault-account-mismatch');
    const subject = await subjects.findOne(subjectFilter);
    if (!subject || subject.name !== expectedName || subject.vaultRetiredAt)
      return blocked('subject-not-found-or-changed');
    const earlyBlock = await metadataBlockers();
    if (earlyBlock) return blocked(earlyBlock);
    await jobs.insertOne({ ...key, purpose: 'empty-retirement', state: 'prepared',
      destructiveEnabled: false, createdAt: new Date(), updatedAt: new Date() });
    // Journal precedes lock acquisition. An uncertain acquisition is never
    // blindly unlocked; the operation ID is available for manual recovery.
    const acquired = await lockEmptyVaultSubject(db, ownerId, slug, { operationId });
    if (!acquired) {
      await transition('prepared', 'blocked', { reason: 'subject-locked-or-active' });
      return blocked('subject-locked-or-active');
    }
    let state = 'prepared';
    let finalizationStarted = false;
    let result;
    try {
      await transition(state, 'inspecting');
      state = 'inspecting';
      const plan = await planner(client, db.collection('vault_drafts'), key);
      if (plan?.ready !== true || plan.advisoryOnly !== true ||
          !Array.isArray(plan.files) || !SHA.test(plan.snapshot || '')) {
        result = blocked(plan?.reason === 'pending-vault-drafts' ? 'pending-vault-drafts' : 'github-scan-unconfirmed');
      } else if (plan.files.length !== 0) {
        result = { ...blocked('github-notes-exist'), noteCount: plan.files.length };
      } else {
        const head = await client.call('/git/ref/heads/' + encodeURIComponent(client.branch));
        if (head?.object?.sha !== plan.snapshot) {
          result = blocked('github-head-changed');
        } else {
          // This is an internal recoverable metadata retirement, NOT a
          // permanent deletion. A later external GitHub write may still
          // reference the retained subject; recovery can identify its row.
          finalizationStarted = true;
          result = await withAtomicBackupImport(db, async session => {
            // MongoDB retries contain no remote side effects. Serialize all
            // metadata checks with the account and exact exclusive operation.
            const liveFilter = { ...accountFilter(),
              'vault.status': 'connected', 'vault.repoId': repoId,
              'vault.installationId': installationId,
              'vaultImportLock.operationId': operationId,
              'vaultImportLock.state': 'acquired' };
            const live = await users.findOne(liveFilter, { session });
            if (!accountMatches(live)) return blocked('vault-account-mismatch');
            const updated = await users.updateOne(liveFilter,
              { $set: { updatedAt: new Date() } }, { session });
            if (updated.matchedCount !== 1) return blocked('vault-account-changed');
            if (!await subjects.findOne(ownedLock, { session }))
              return blocked('subject-lock-or-name-changed');
            const reason = await metadataBlockers(session);
            if (reason) return blocked(reason);
            const now = new Date();
            const retired = await subjects.updateOne(ownedLock, {
              $set: { vaultRetiredAt: now, vaultRetiredRepoId: repoId },
            }, { session });
            if (retired.matchedCount !== 1) throw deny('vault-empty-retirement-lock-lost');
            await transition('inspecting', 'metadata-retired', {
              snapshot: plan.snapshot, fileCount: 0, metadataRetiredAt: now,
            }, session);
            return { retired: true, subjectRetained: true, lockRetained: true,
              githubFilesChanged: false, operationId };
          });
          // Only a confirmed transaction return authorizes release when it
          // made no retirement. Any thrown result after starting it retains
          // the subject fence, including ambiguous commit acknowledgements.
          finalizationStarted = false;
          if (result.retired) return result;
        }
      }
    } catch (error) {
      if (finalizationStarted) {
        // CAS cannot overwrite a successful committed retirement receipt.
        try { await transition(state, 'needs-recovery', { reason: 'retirement-outcome-unconfirmed' }); }
        catch { /* retain the lock and journal for audited recovery */ }
        throw error;
      }
      try {
        await releaseVaultSubjectPreflight(db, ownerId, slug, operationId);
        await transition(state, 'released', { reason: 'inspection-failed' });
      } catch (releaseError) {
        try { await transition(state, 'needs-recovery', { reason: 'lock-release-unconfirmed' }); }
        catch { /* never claim lock release */ }
        releaseError.cause = error;
        throw releaseError;
      }
      throw error;
    }
    try {
      await releaseVaultSubjectPreflight(db, ownerId, slug, operationId);
      await transition(state, 'released', { reason: result.reason });
    } catch (error) {
      try { await transition(state, 'needs-recovery', { reason: 'lock-release-unconfirmed' }); }
      catch { /* retain audit evidence */ }
      throw error;
    }
    return result;
  }, { operationId });
}
