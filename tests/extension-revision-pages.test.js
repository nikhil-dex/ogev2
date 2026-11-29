import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { hasActiveExtensionToken } from '../lib/extension-token.js';

test('extension setup explains token lifecycle and keeps token actions available', async () => {
  const page = await readFile(new URL('../app/extension/page.js', import.meta.url), 'utf8');
  assert.ok(page.includes('/api/extension-token'));
  assert.match(page, /Generate token/);
  assert.match(page, /Rotate token/);
  assert.match(page, /Revoke token/);
  assert.match(page, /chrome:\/\/extensions/);
  assert.match(page, /Saved Links/);
});

test('revision history can restore only a selected version belonging to the signed-in owner', async () => {
  const page = await readFile(new URL('../app/revision-history/page.js', import.meta.url), 'utf8');
  const route = await readFile(new URL('../app/api/revision-history/route.js', import.meta.url), 'utf8');
  assert.match(page, /revisionIndex: selected\.revisionIndex/);
  assert.match(page, /Restore this version/);
  assert.match(route, /const ownerId = session\?\.user\?\.id/);
  assert.match(route, /findOne\(\{ _id: new ObjectId\(noteId\), ownerId \}, \{ session \}\)/);
  assert.match(route, /withActiveOwnerMutation\(db, ownerId/);
  assert.match(route, /updatedRevisions = \[\.\.\.revisions/);
  assert.match(route, /restoreFilter\.updatedAt = note\.updatedAt/);
});

test('revision queue has subject filtering, a non-destructive skip, and recall ratings', async () => {
  const page = await readFile(new URL('../app/revision/page.js', import.meta.url), 'utf8');
  assert.match(page, /revision-subject-filter/);
  assert.match(page, /setNotes\(\(current\) =>/);
  assert.match(page, /Skipped cards return to the end of your queue/);
  for (const rating of ['again', 'hard', 'good', 'easy']) assert.ok(page.includes("value: '" + rating + "'"));
  assert.ok(page.includes('/api/revision'));
});

test('homepage extension tile reflects authorization without claiming local installation', async () => {
  const home = await readFile(new URL('../app/page.js', import.meta.url), 'utf8');
  assert.match(home, /extensionTokenHash: 1, extensionTokenExpiresAt: 1/);
  assert.match(home, /hasActiveExtensionToken\(account\)/);
  assert.match(home, /homeModuleIdForHref\(module.href\)/);
  assert.match(home, /item.href === '\/extension'/);
  assert.match(home, /Account authorized/);
  assert.match(home, /Manage extension/);
  assert.match(home, /Set up extension/);
});
test('extension management prioritizes direct login and keeps manual credentials collapsed', async () => {
  const page = await readFile(new URL('../app/extension/page.js', import.meta.url), 'utf8');
  assert.match(page, /Account → Sign in to Oge/);
  assert.match(page, /No token copying is required/);
  assert.match(page, /oge.noyau.in/);
  assert.match(page, /<details className="oge-extension-advanced">/);
  assert.ok(page.indexOf('Sign in to Oge') < page.indexOf('<details className="oge-extension-advanced">'));
  assert.match(page, /not whether this particular browser has the extension installed/);
  assert.match(page, /window.addEventListener\('focus', refresh\)/);
  assert.match(page, /window.removeEventListener\('focus', refresh\)/);
  assert.match(page, /if \(reading.current \|\| mutation.current\) return/);
});

test('extension authorization expires and requires a token', () => {
  const now = new Date('2026-11-29T00:00:00Z');
  assert.equal(hasActiveExtensionToken({extensionTokenHash:'hash',extensionTokenExpiresAt:'2026-11-30T00:00:00Z'},now),true);
  assert.equal(hasActiveExtensionToken({extensionTokenHash:'hash',extensionTokenExpiresAt:now},now),false);
  assert.equal(hasActiveExtensionToken({extensionTokenExpiresAt:'2026-11-30T00:00:00Z'},now),false);
  assert.equal(hasActiveExtensionToken({extensionTokenHash:'hash',extensionTokenExpiresAt:'invalid'},now),false);
});
test('extension source action pairs theme foreground and background across interaction states', async () => {
  const css = await readFile(new URL('../app/globals.css', import.meta.url), 'utf8');
  assert.match(css, /\.oge-extension-hub \.oge-extension-steps li a\.oge-primary-link\{[^}]*background:var\(--paper\);color:var\(--ink\)/);
  assert.match(css, /a\.oge-primary-link:hover,\.oge-extension-hub \.oge-extension-steps li a\.oge-primary-link:focus-visible\{[^}]*background:var\(--paper\);color:var\(--ink\)/);
});
