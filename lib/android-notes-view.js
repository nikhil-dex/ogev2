import { tokenFilter, androidProfile } from './android-session.js';
import { newAuthorizationCode, codeHash } from './extension-authorization.js';
import { ownerMutationFilter } from './active-owner-mutation.js';
import { vaultNotesAvailable } from './oge-vault-workspace-routing.js';

export const viewCookie = '__Host-oge-notes-view';
const routes = new Map([
  ['/vault/notes', ['GET']], ['/api/vault/notes-main', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']],
  ['/api/vault/drafts', ['GET', 'PUT', 'POST', 'DELETE']], ['/api/subjects', ['GET', 'POST']],
  ['/api/vault/subjects/retire', ['DELETE']], ['/api/vault/media', ['GET', 'POST']],
  ['/api/preferences/features', ['GET']], ['/api/notes/cleanup', ['POST']],
]);
export const notesViewRoute = (path, method) => routes.get(path)?.includes(method) === true;

export async function issueNotesView(db, authorization) {
  const filter = tokenFilter(authorization);
  if (!filter) return null;
  const secret = newAuthorizationCode();
  const grant = await db.collection('androidLoginGrants').findOneAndUpdate(filter,
    { $set: { notesViewHash: codeHash(secret) } }, { returnDocument: 'after', projection: { expiresAt: 1 } });
  return grant && { credential: grant._id + '.' + secret, expiresAt: grant.expiresAt };
}

export async function readNotesView(db, credential) {
  const parsed = tokenFilter('Bearer ' + credential);
  if (!parsed) return null;
  // This secret is only matched against the Notes-view hash. It cannot be
  // exchanged for the native bearer or an Auth.js session.
  const grant = await db.collection('androidLoginGrants').findOne({
    _id: parsed._id, notesViewHash: parsed.tokenHash, expiresAt: parsed.expiresAt,
  }, { projection: { owner: 1, version: 1 } });
  if (!grant) return null;
  const account = await db.collection('users').findOne(ownerMutationFilter(grant.owner, { sessionVersion: grant.version }),
    { projection: { notesStorage: 1, onboardingComplete: 1, vault: 1 } });
  if (!account || androidProfile(account).setupRequired || !vaultNotesAvailable(account)) return null;
  return { user: { id: grant.owner, sessionVersion: grant.version } };
}
