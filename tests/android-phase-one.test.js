import test from 'node:test';
import assert from 'node:assert/strict';
import { androidProfile, exchangeGrant, grantDeadline, issueGrant, readAndroidProfile, tokenFilter } from '../lib/android-session.js';
import { newAuthorizationCode, verifierChallenge } from '../lib/extension-authorization.js';
import { loginReturn } from '../lib/oge-login-return.js';

test('mobile setup follows the account, including legacy and disconnected workspaces', () => {
  for (const [account, expected] of [
    [{}, true], [{ onboardingComplete: true, notesStorage: 'github' }, true],
    [{ onboardingComplete: true, notesStorage: 'github', vault: { repoId: 9 } }, false],
    [{ onboardingComplete: true, notesStorage: 'github', vault: { status: 'disconnected' } }, false],
    [{ onboardingComplete: true, notesStorage: 'mongodb' }, false],
    [{ onboardingComplete: true, notesStorage: 'unselected' }, true],
  ]) assert.equal(androidProfile(account).setupRequired, expected);
});

test('mobile authorization preserves an internal return and caps password expiry', () => {
  const resume = '/android/authorize?state=test&challenge=test';
  assert.equal(loginReturn(resume), resume);
  assert.equal(loginReturn('https://elsewhere.example' + resume), '/');
  const now = Date.now();
  const account = { expires: new Date(now + 86400000).toISOString(),
    user: { authProvider: 'credentials', passwordSignedInAt: now - 7 * 3600000 } };
  assert.equal(grantDeadline(account, now), now + 3600000);
});

test('exchange consumes a short-lived grant only with the original verifier', async () => {
  const verifier = newAuthorizationCode();
  let row;
  const col = { async createIndex() {}, async insertOne(doc) { row = doc; },
    async updateOne(filter, changes) {
      if (filter._id !== row._id || filter.challenge !== row.challenge ||
        row.expiresAt <= filter.expiresAt.$gt) return { modifiedCount: 0 };
      row.tokenHash = changes[0].$set.tokenHash;
      row.expiresAt = row.deadline;
      delete row.challenge;
      return { modifiedCount: 1 };
    }, async findOne(filter) {
      return row._id === filter._id && row.tokenHash === filter.tokenHash && row.expiresAt > filter.expiresAt.$gt ? row : null;
    } };
  const db = { collection: name => name === 'androidLoginGrants' ? col : { async findOne(filter) {
    assert.equal(filter.googleSub, 'owner'); assert.equal(filter.$or[0].sessionVersion, 0);
    return { email: 'student@example.org', onboardingComplete: true };
  } } };
  const session = { user: { id: 'owner', sessionVersion: 0, authProvider: 'google' }, expires: new Date(Date.now() + 3600000).toISOString() };
  const code = await issueGrant(db, session, verifierChallenge(verifier));
  assert.notEqual(row._id, code);
  assert.equal(await exchangeGrant(db, code, newAuthorizationCode()), null);
  const [token, replay] = await Promise.all([exchangeGrant(db, code, verifier), exchangeGrant(db, code, verifier)]);
  assert.equal(replay, null);
  const filter = tokenFilter('Bearer ' + token);
  assert.equal((await readAndroidProfile(db, filter)).email, 'student@example.org');
  assert.equal(tokenFilter('Bearer ' + code), null);
  row.expiresAt = new Date(0);
  assert.equal(await readAndroidProfile(db, filter), null);
});
