import { notesViewAuth as auth } from '../../../../../lib/notes-view-auth.js';
import { getDatabase } from '../../../../../lib/mongodb.js';
import { readLimitedBody } from '../../../../../lib/read-limited-body.js';
import { checkOwnerMutationLimit, rateLimitResponse } from '../../../../../lib/rate-limit.js';
import { ownerMutationFilter } from '../../../../../lib/active-owner-mutation.js';
import { getVaultNoteClient } from '../../../../../lib/oge-vault-notes.js';
import { deleteVaultSubject } from '../../../../../lib/oge-vault-delete-subject.js';
import { vaultNotesAvailable } from '../../../../../lib/oge-vault-workspace-routing.js';
import { VaultGitHubError } from '../../../../../lib/oge-vault-github.js';

export const runtime = 'nodejs';
const json = (data, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store' },
});

export async function DELETE(request) {
  const session = await auth();
  const ownerId = session?.user?.id;
  if (!ownerId) return json({ error: 'Sign in to delete a subject.' }, 401);
  const sessionVersion = session.user.sessionVersion;
  const slug = new URL(request.url).searchParams.get('slug') || '';
  try {
    const db = await getDatabase();
    const throttle = await checkOwnerMutationLimit(db, ownerId, 'subjects');
    if (!throttle.allowed) return rateLimitResponse(throttle);
    const account = await db.collection('users').findOne(
      ownerMutationFilter(ownerId, { sessionVersion }),
      { projection: { vault: 1, notesStorage: 1 } },
    );
    if (!account) return json({ error: 'Account session expired.' }, 401);
    if (!vaultNotesAvailable(account))
      return json({ error: 'Reconnect to your GitHub Vault before deleting a subject.' }, 409);
    let data;
    try { data = JSON.parse(await readLimitedBody(request, 4 * 1024)); }
    catch (error) { return json({ error: 'Invalid subject deletion request.' }, error?.status || 400); }
    if (data?.confirmed !== true || typeof data.name !== 'string' || !data.name.trim() ||
        data.name.length > 60 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(slug))
      return json({ error: 'Confirm the exact subject before deleting it.' }, 400);
    const client = await getVaultNoteClient(db, { ownerId, sessionVersion });
    if (client.vault.repoId !== account.vault.repoId || client.vault.installationId !== account.vault.installationId)
      return json({ error: 'The Vault connection changed. Refresh Settings and try again.' }, 409);
    return json(await deleteVaultSubject(db, client, { ownerId, subjectId: slug.toLowerCase(),
      expectedName: data.name, credential: { sessionVersion } }));
  } catch (error) {
    if (error instanceof VaultGitHubError) {
      const messages = {
        'last-active-subject': 'Keep at least one active subject.',
        'subject-not-found-or-changed': 'The subject changed. Refresh Settings and try again.',
        'subject-locked-or-active': 'A subject operation is in progress. Try again after it finishes.',
        'pending-vault-drafts': 'Resolve unsaved Vault drafts before deleting this subject.',
        'vault-subject-deletion-too-large': 'This subject exceeds the 200-note limit for one deletion. Delete some notes before retrying.',
        'vault-deletion-commit-unconfirmed': 'GitHub has not confirmed the deletion. Try again to check its status.',
      };
      return json({ error: messages[error.message] || 'Could not confirm Vault subject deletion. Refresh Settings before retrying.' },
        error.status === 429 ? 429 : 409);
    }
    console.error('Vault subject deletion failed:', error?.name);
    return json({ error: 'Could not confirm Vault subject deletion. Refresh Settings before retrying.' }, 500);
  }
}
