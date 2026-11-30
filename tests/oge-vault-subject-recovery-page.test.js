import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('retired subjects are omitted from web and extension subject selectors', async () => {
  for (const path of ['app/api/subjects/route.js', 'app/api/extension/subjects/route.js']) {
    const code = await source(path);
    assert.match(code, /vaultRetiredAt: \{ \$exists: false \}/);
  }
});

test('recovery page and action use the session owner and exact retirement identity', async () => {
  const page = await source('app/vault/subjects/recovery/page.js');
  const action = await source('app/vault/subjects/recovery/actions.js');
  assert.match(page, /ownerMutationFilter\(ownerId,/);
  assert.match(page, /find\(\{ ownerId, vaultRetiredAt:/);
  assert.match(page, /action=\{restoreSubject\}/);
  assert.match(action, /const ownerId = session\.user\.id/);
  assert.match(action, /checkOwnerMutationLimit\(db, ownerId, 'subjects'\)/);
  assert.match(action, /await restoreRetiredEmptyVaultSubject\(db,/);
  assert.doesNotMatch(action, /formData\.get\('ownerId'\)/);
  assert.doesNotMatch(action, /deleteOne\(|deleteMany\(/);
});
