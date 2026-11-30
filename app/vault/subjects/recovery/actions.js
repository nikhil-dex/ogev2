'use server';
import { auth } from '../../../../auth.js';
import { getDatabase } from '../../../../lib/mongodb.js';
import { checkOwnerMutationLimit } from '../../../../lib/rate-limit.js';
import { restoreRetiredEmptyVaultSubject } from '../../../../lib/oge-vault-empty-subject-restore.js';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

export async function restoreSubject(formData) {
  const session = await auth();
  if (!session?.user?.id) redirect('/register');
  let result = 'failed';
  try {
    const db = await getDatabase();
    const ownerId = session.user.id;
    if (!(await checkOwnerMutationLimit(db, ownerId, 'subjects')).allowed)
      throw new Error('Rate limited');
    await restoreRetiredEmptyVaultSubject(db, {
      ownerId, subjectId: formData.get('subjectId'), operationId: formData.get('operationId'),
    }, { credential: { sessionVersion: session.user.sessionVersion } });
    result = 'restored';
  } catch (error) {
    console.error('Vault subject restore failed:', error?.name);
  }
  revalidatePath('/vault/subjects/recovery');
  revalidatePath('/vault/notes');
  redirect('/vault/subjects/recovery?result=' + result);
}
