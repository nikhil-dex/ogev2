import { codeHash, newAuthorizationCode, validProof, verifierChallenge } from './extension-authorization.js';
import { ownerMutationFilter } from './active-owner-mutation.js';

import { mobileModuleChoices } from './android-modules.js';

const lifetime = 8 * 3600000;
export function grantDeadline(session, now) {
  const browserEnd = Date.parse(session.expires);
  const start = session.user.authProvider === 'credentials' ? session.user.passwordSignedInAt : now;
  return Math.min(browserEnd, start + lifetime);
}

export function androidProfile(account) {
  const needsVault = account.notesStorage === 'github' && !account.vault?.repoId &&
    !['disconnected', 'suspended', 'revoked'].includes(account.vault?.status);
  return { name: account.displayName || account.name || '', email: account.email || '', moduleChoices: mobileModuleChoices(account),
    setupRequired: !account.onboardingComplete || account.notesStorage === 'unselected' || needsVault };
}

export async function issueGrant(db, session, challenge) {
  const now = Date.now();
  const deadline = grantDeadline(session, now);
  if (!validProof(challenge) || !Number.isFinite(deadline) || deadline <= now) return null;
  const grants = db.collection('androidLoginGrants');
  await grants.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  const code = newAuthorizationCode();
  await grants.insertOne({ _id: codeHash(code), challenge, owner: session.user.id,
    version: session.user.sessionVersion, deadline: new Date(deadline),
    expiresAt: new Date(Math.min(deadline, now + 120000)) });
  return code;
}

// Direct password authentication already proves possession of the credential.
export async function passwordGrant(db, user) {
  const grants = db.collection('androidLoginGrants');
  await grants.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  const id = codeHash(newAuthorizationCode());
  const secret = newAuthorizationCode();
  await grants.insertOne({ _id: id, owner: user.id, version: user.sessionVersion,
    tokenHash: codeHash(secret), expiresAt: new Date(Date.now() + lifetime) });
  return id + '.' + secret;
}

export async function exchangeGrant(db, code, verifier) {
  if (!validProof(code) || !validProof(verifier)) return null;
  const id = codeHash(code);
  const secret = newAuthorizationCode();
  // One atomic transition consumes the code, including under simultaneous retries.
  const result = await db.collection('androidLoginGrants').updateOne(
    { _id: id, challenge: verifierChallenge(verifier), expiresAt: { $gt: new Date() } },
    [{ $set: { tokenHash: codeHash(secret), expiresAt: '$deadline' } }, { $unset: 'challenge' }]);
  return result.modifiedCount === 1 ? id + '.' + secret : null;
}

export function tokenFilter(header) {
  const match = /^Bearer ([a-f0-9]{64})\.([A-Za-z0-9_-]{43})$/.exec(header || '');
  return match ? { _id: match[1], tokenHash: codeHash(match[2]), expiresAt: { $gt: new Date() } } : null;
}

export async function readAndroidProfile(db, filter) {
  const grant = await db.collection('androidLoginGrants').findOne(filter);
  if (!grant) return null;
  const account = await db.collection('users').findOne(ownerMutationFilter(grant.owner, { sessionVersion: grant.version }),
    { projection: { name: 1, displayName: 1, email: 1, onboardingComplete: 1, notesStorage: 1, homeModules: 1,
      optionalFeatures: 1, 'vault.repoId': 1, 'vault.status': 1 } });
  return account ? androidProfile(account) : null;
}
