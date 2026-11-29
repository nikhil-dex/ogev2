import { auth } from '../../auth.js';
import { redirect } from 'next/navigation';
import { getDatabase } from '../../lib/mongodb.js';
import { ownerMutationFilter } from '../../lib/active-owner-mutation.js';
import { connectedVaultStorageAvailable } from '../../lib/oge-vault-workspace-routing.js';
import CustomsClient from './customs-client.js';

export const metadata = { title: 'Custom Pages', description: 'Open your personal documents and custom pages.' };
export const dynamic = 'force-dynamic';

export default async function CustomsPage({ searchParams }) {
  const session = await auth();
  if (!session?.user?.id) redirect('/register');
  const db = await getDatabase();
  const ownerId = session.user.id, sessionVersion = session.user.sessionVersion;
  const account = await db.collection('users').findOne(
    ownerMutationFilter(ownerId, { sessionVersion }),
    { projection: { vault: 1, notesStorage: 1 } },
  );
  if (!account) redirect('/register');
  if (account.notesStorage !== 'github') redirect('/');
  const connected = connectedVaultStorageAvailable(account);
  const params = await searchParams;
  return <CustomsClient connected={connected} initialRefresh={params?.refresh === 'true'} />;
}
