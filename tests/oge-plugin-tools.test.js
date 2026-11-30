import test from 'node:test';
import assert from 'node:assert/strict';
import { OGE_NOTE_TOOLS, validatePluginArguments } from '../lib/oge-plugin-tools.js';
import { executeOgeNoteTool, pluginStorage } from '../lib/oge-plugin-notes.js';

test('all tools declare scoped authorization and destructive actions', () => {
  assert.equal(OGE_NOTE_TOOLS.length, 8);
  for (const tool of OGE_NOTE_TOOLS) {
    assert.equal(tool.securitySchemes[0].type, 'oauth2');
    assert.equal(tool.securitySchemes[0].scopes[0], tool.name === 'delete_subject' ? 'subjects:delete' : tool.name === 'create_subject' ? 'subjects:write' : tool.annotations.readOnlyHint ? 'notes:read' : 'notes:write');
    assert.equal(tool.inputSchema.additionalProperties, false);
  }
  assert.equal(OGE_NOTE_TOOLS.find(t => t.name === 'delete_note').annotations.destructiveHint, true);
});

test('tool arguments cannot select another owner or omit revision and confirmation', () => {
  assert.throws(() => validatePluginArguments('get_note', { id: 'abc', ownerId: 'other' }));
  assert.throws(() => validatePluginArguments('update_note', { id: 'abc', heading: 'A', answer: 'B' }));
  assert.throws(() => validatePluginArguments('delete_note', { id: 'abc', version: 'v', confirmed: false }));
  assert.throws(() => validatePluginArguments('create_note', { subjectSlug: 'abc', heading: 'A', answer: ' '.repeat(3) }));
  assert.doesNotThrow(() => validatePluginArguments('delete_note', { id: 'abc', version: 'v', confirmed: true }));
});

test('scope checks run before any database access', async () => {
  const db = { collection() { throw Error('Unexpected database access'); } };
  await assert.rejects(executeOgeNoteTool(db, null, 'list_subjects', {}), /Authorization required/);
  await assert.rejects(executeOgeNoteTool(db, { scopes: ['notes:read'] }, 'delete_note', { id: 'abc', version: 'v', confirmed: true }), /Authorization required/);
});

test('selected disconnected GitHub storage never falls back to MongoDB', () => {
  assert.equal(pluginStorage({ notesStorage: 'mongodb' }), 'mongodb');
  assert.throws(() => pluginStorage({ notesStorage: 'github' }), /No MongoDB fallback/);
  assert.throws(() => pluginStorage({ notesStorage: 'unselected' }), /storage setup/);
});

test('Vault subject creation has an independent write scope and bounded arguments', async () => {
  const tool = validatePluginArguments('create_subject', { name: 'Review calendar' });
  assert.equal(tool.annotations.readOnlyHint, false);
  assert.equal(tool.annotations.destructiveHint, false);
  assert.deepEqual(tool.securitySchemes[0].scopes, ['subjects:write']);
  for (const args of [{}, { name: '' }, { name: ' '.repeat(3) }, { name: 'a'.repeat(61) }, { name: 'A', ownerId: 'foreign' }]) {
    assert.throws(() => validatePluginArguments('create_subject', args));
  }
  const db = { collection() { throw Error('Unexpected database access'); } };
  await assert.rejects(executeOgeNoteTool(db, { scopes: ['notes:read', 'notes:write'] }, 'create_subject', { name: 'Review' }), /Authorization required/);
});

test('empty-subject deletion requires its own permission and exact confirmation', async () => {
  const args = { subjectSlug: 'subject', name: 'Review', confirmed: true };
  const tool = validatePluginArguments('delete_subject', args);
  assert.equal(tool.annotations.destructiveHint, true);
  assert.equal(tool.annotations.readOnlyHint, false);
  assert.deepEqual(tool.securitySchemes[0].scopes, ['subjects:delete']);
  for (const bad of [{ ...args, confirmed: false }, { subjectSlug: 'subject', confirmed: true }, { ...args, ownerId: 'other' }])
    assert.throws(() => validatePluginArguments('delete_subject', bad));
  await assert.rejects(executeOgeNoteTool({ collection() { throw Error('Unexpected database access'); } },
    { scopes: ['notes:read', 'notes:write', 'subjects:write'] }, 'delete_subject', args), /Authorization required/);
});
