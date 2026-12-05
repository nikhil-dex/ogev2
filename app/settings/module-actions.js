'use server';

import { auth } from '../../auth.js';
import { getDatabase } from '../../lib/mongodb.js';
import { revalidatePath } from 'next/cache';
import { ownerMutationFilter } from '../../lib/active-owner-mutation.js';
import { validateHomeModules } from '../../lib/home-modules.js';

export async function saveHomeModules(formData) {
  const session = await auth();
  if (!session?.user?.id) return { error: 'Sign in again to save homepage preferences.' };
  const modules = formData.getAll('homeModule');
  if (!validateHomeModules(modules)) return { error: 'Invalid homepage module selection.' };
  const db = await getDatabase();
  const saved = await db.collection('users').findOneAndUpdate(
    ownerMutationFilter(session.user.id, { sessionVersion: session.user.sessionVersion }),
    { $set: { homeModules: modules, updatedAt: new Date() } },
    { returnDocument: 'after', projection: { homeModules: 1, _id: 0 } },
  );
  if (!saved) return { error: 'Your session has expired. Sign in again to save homepage preferences.' };
  revalidatePath('/');
  revalidatePath('/settings');
  revalidatePath('/vault/notes');
  return { modules: saved.homeModules };
}
