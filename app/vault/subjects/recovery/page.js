import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '../../../../auth.js';
import { getDatabase } from '../../../../lib/mongodb.js';
import { ownerMutationFilter } from '../../../../lib/active-owner-mutation.js';
import { vaultNotesAvailable } from '../../../../lib/oge-vault-workspace-routing.js';
import SiteNavbar from '../../../components/site-navbar';
import { restoreSubject } from './actions.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Restore retired subjects', robots: { index: false, follow: false } };

export default async function RetiredSubjects({ searchParams }) {
  const session = await auth();
  if (!session?.user?.id) redirect('/register');
  const db = await getDatabase();
  const ownerId = session.user.id;
  const account = await db.collection('users').findOne(
    ownerMutationFilter(ownerId, { sessionVersion: session.user.sessionVersion }),
    { projection: { vault: 1, notesStorage: 1, vaultImportLock: 1 } });
  if (!account) redirect('/register');
  const ready = vaultNotesAvailable(account) && !account.vaultImportLock;
  const rows = await db.collection('subjects').find({ ownerId, vaultRetiredAt: { $type: 'date' } },
    { projection: { _id: 0, slug: 1, name: 1, vaultRetiredAt: 1, vaultRetiredRepoId: 1, vaultDeletionOperationId: 1 } })
    .sort({ vaultRetiredAt: -1 }).limit(1000).toArray();
  const result = (await searchParams)?.result;
  return <main className="shell oge-shell oge-feature-page">
    <SiteNavbar actions={<Link href="/vault">Back to Vault</Link>} />
    <section className="oge-settings-card">
      <h1>Restore retired subjects</h1>
      <p>Removing an empty Vault subject hides it from active selectors. Its original ID is retained, and no GitHub note files are deleted. Restore it to make it writable again, including if new notes were added directly in GitHub.</p>
      {!ready && <p role="status">Reconnect the original GitHub Vault or resolve its recovery lock to restore a subject.</p>}
      {result === 'restored' && <p role="status">Subject restored. Refresh Notes to see it.</p>}
      {result === 'failed' && <p role="alert">Restore was not confirmed. Refresh this list before retrying. If the subject remains locked, contact Oge support.</p>}
      {!rows.length && <p>No retired subjects.</p>}
      {rows.map(row => <form key={row.slug} action={restoreSubject} className="oge-settings-data-actions">
        <span>{row.name}</span>
        <input type="hidden" name="subjectId" value={row.slug}/>
        <input type="hidden" name="operationId" value={row.vaultDeletionOperationId || ''}/>
        <button className="oge-google-button" type="submit" disabled={!ready || row.vaultRetiredRepoId !== account.vault?.repoId || !row.vaultDeletionOperationId}>Restore subject</button>
      </form>)}
      <Link href="/vault/notes">Open Notes</Link>
    </section>
  </main>;
}
