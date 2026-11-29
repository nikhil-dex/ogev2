import test from 'node:test';
import assert from 'node:assert/strict';
import { mobileNavigationForAccount, mobileWorkspaceRoute, mobileActiveTab } from '../lib/mobile-navigation.js';

const vault = { status: 'connected', repoId: 123, installationId: 456 };
const env = { OGE_VAULT_MAIN_PREVIEW: 'true', OGE_VAULT_HYBRID_DRAFT_PREVIEW: 'true', OGE_LEARNING_TRACKS_PREVIEW: 'true' };

test('mobile navigation respects storage mode and feature availability', () => {
  const mongo = mobileNavigationForAccount({ notesStorage: 'mongodb', vault, optionalFeatures: [] }, env);
  assert.equal(mongo.notesHref, '/notes');
  assert.equal(mongo.revisionHref, '/revision');
  assert.equal(mongo.files, false);
  assert.equal(mongo.news, false);
  assert.equal(mongo.dictionary, false);
  assert.equal(mongo.tracks, true);
  const github = mobileNavigationForAccount({ notesStorage: 'github', vault }, env);
  assert.equal(github.notesHref, '/vault/notes');
  assert.equal(github.revisionHref, '/vault/study');
  assert.equal(github.historyHref, '/vault/history');
  assert.equal(github.files, true);
  assert.equal(github.quickNotes, true);
  const disconnected = mobileNavigationForAccount({ notesStorage: 'github' }, {});
  assert.equal(disconnected.notesHref, '/vault?setup=onboarding');
  assert.equal(disconnected.revisionHref, null);
  assert.equal(disconnected.quickNotes, false);
  assert.equal(disconnected.tracks, false);
});

test('mobile navigation excludes public, onboarding and privileged routes', () => {
  for (const path of ['/register', '/onboarding', '/privacy', '/terms', '/support', '/ogeadmin', '/extension/authorize', '/api/notes']) {
    assert.equal(mobileWorkspaceRoute(path), false, path);
  }
  for (const path of ['/', '/notes', '/vault/notes', '/vault/study', '/profile', '/files', '/learning-tracks']) {
    assert.equal(mobileWorkspaceRoute(path), true, path);
  }
  assert.equal(mobileActiveTab('/vault/notes'), 'notes');
  assert.equal(mobileActiveTab('/vault/study'), 'study');
  assert.equal(mobileActiveTab('/saved-links'), 'links');
  assert.equal(mobileActiveTab('/files'), 'more');
});


test('More menu filters available modules using the saved homepage selection', () => {
  const account = { notesStorage: 'github', vault, homeModules: ['airnotes', 'learning-tracks', 'files'], optionalFeatures: ['dictionary'] };
  const result = mobileNavigationForAccount(account, env);
  assert.equal(result.airnotes, true);
  assert.equal(result.tracks, true);
  assert.equal(result.files, true);
  assert.equal(result.quickNotes, false);
  assert.equal(result.historyHref, null);
  assert.equal(result.customs, false);
  assert.equal(result.backup, false);
  assert.equal(result.extension, false);
  assert.equal(result.news, false);
  assert.equal(result.dictionary, true);
  // The fixed primary tabs are unaffected by More menu preferences.
  assert.equal(result.notesHref, '/vault/notes');
  assert.equal(result.revisionHref, '/vault/study');
});

test('empty module selection hides every optional More module; legacy defaults are preserved', () => {
  const base = { notesStorage: 'github', vault, optionalFeatures: [] };
  const empty = mobileNavigationForAccount({ ...base, homeModules: [] }, env);
  for (const field of ['airnotes', 'quickNotes', 'files', 'customs', 'backup', 'tracks', 'extension', 'news', 'dictionary']) {
    assert.equal(empty[field], false, field);
  }
  assert.equal(empty.historyHref, null);
  const legacy = mobileNavigationForAccount(base, env);
  assert.equal(legacy.extension, true);
  assert.equal(legacy.airnotes, true);
  assert.equal(legacy.historyHref, '/vault/history');
  const unavailable = mobileNavigationForAccount({ notesStorage: 'mongodb', homeModules: ['files', 'learning-tracks', 'customs', 'backup'] }, {});
  assert.equal(unavailable.files, false);
  assert.equal(unavailable.tracks, false);
  assert.equal(unavailable.customs, false);
  assert.equal(unavailable.backup, false);
});
