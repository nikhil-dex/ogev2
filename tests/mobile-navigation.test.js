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
