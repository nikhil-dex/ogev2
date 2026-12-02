import { auth } from '../../../../../auth.js';
import { getDatabase } from '../../../../../lib/mongodb.js';
import { readLimitedBody } from '../../../../../lib/read-limited-body.js';
import { checkOwnerMutationLimit, rateLimitResponse } from '../../../../../lib/rate-limit.js';
import { ownerMutationFilter } from '../../../../../lib/active-owner-mutation.js';
import { getVaultNoteClient } from '../../../../../lib/oge-vault-notes.js';
import { retireEmptyVaultSubject } from '../../../../../lib/oge-vault-empty-subject-retirement.js';
import { vaultNotesAvailable } from '../../../../../lib/oge-vault-workspace-routing.js';
import { VaultGitHubError } from '../../../../../lib/oge-vault-github.js';

export const runtime = 'nodejs';
const json = (data, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store' },
});

export async function DELETE(request) {
  const session = await auth();
  const ownerId = session?.user?.id;
  if (!ownerId) return json({ error: 'Sign in to retire a subject.' }, 401);
  if (process.env.OGE_VAULT_EMPTY_SUBJECT_RETIRE_INTERNAL !== 'true')
    return json({ error: 'Subject retirement is unavailable in this Vault deployment.' }, 409);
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
      return json({ error: 'Reconnect to your GitHub Vault before retiring a subject.' }, 409);
    let data;
    try { data = JSON.parse(await readLimitedBody(request, 4 * 1024)); }
    catch (error) { return json({ error: 'Invalid subject retirement request.' }, error?.status || 400); }
    if (data?.confirmed !== true || typeof data.name !== 'string' || !data.name.trim() ||
        data.name.length > 60 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(slug))
      return json({ error: 'Confirm the exact subject before retiring it.' }, 400);
    const credential = { sessionVersion };
    const client = await getVaultNoteClient(db, { ownerId, ...credential }, { readOnly: true });
    const retirement = await retireEmptyVaultSubject(db, client, {
      ownerId, repoId: account.vault.repoId, installationId: account.vault.installationId,
      subjectId: slug,
    }, { credential, confirmed: data.confirmed, expectedName: data.name });
    if (retirement.retired) return json({ deleted: slug, recoverable: true });
    const messages = {
      'github-notes-exist': 'This subject contains ' + retirement.noteCount + ' GitHub note(s). Empty the subject before retiring it.',
      'last-active-subject': 'Keep at least one active subject.',
      'subject-not-found-or-changed': 'The subject changed. Refresh Settings and try again.',
      'pending-vault-drafts': 'Resolve unsaved Vault drafts before retiring this subject.',
      'legacy-notes-present': 'Legacy notes still reference this subject.',
      'subject-linked-to-learning-track': 'Unlink the subject from its learning track before retiring it.',
    };
    return json({ error: messages[retirement.reason] || 'Could not verify that this subject can be retired safely.' }, 409);
  } catch (error) {
    if (error instanceof VaultGitHubError)
      return json({ error: 'Could not confirm Vault subject retirement. Refresh Settings before retrying.' },
        error.status === 429 ? 429 : 409);
    console.error('Vault subject retirement failed:', error?.name);
    return json({ error: 'Could not confirm Vault subject retirement. Refresh Settings before retrying.' }, 500);
  }
}
