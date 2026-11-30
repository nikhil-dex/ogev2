import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { ownerMutationFilter, withActiveOwnerMutation } from './active-owner-mutation.js';
import { vaultLegacyCutoverDecision } from './oge-vault-cutover-guard.js';
import { vaultNotesAvailable } from './oge-vault-workspace-routing.js';
import { getVaultNoteClient, listVaultNotePage, readVaultNote } from './oge-vault-notes.js';
import { retireEmptyVaultSubject } from './oge-vault-empty-subject-retirement.js';
import { commitVaultNoteBatch } from './oge-vault-batch.js';
import { withVaultSubjectWrite } from './oge-vault-subject-fence.js';
import { withVaultOwnerDraftWrite } from './oge-vault-import-fence.js';
import { checkRateLimit, checkOwnerMutationLimit } from './rate-limit.js';
import { validatePluginArguments } from './oge-plugin-tools.js';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const PAGE_SIZE = 20;
class OgePluginError extends Error { constructor(message) { super(message); this.name = 'OgePluginError'; } }
const fail = (message) => { throw new OgePluginError(message); };

export function pluginStorage(account, env = process.env) {
  if (!account || account.notesStorage === 'unselected') fail('Complete your Oge storage setup first.');
  if (vaultNotesAvailable(account, env)) return 'github';
  if (account.notesStorage === 'github' || vaultLegacyCutoverDecision(account, { env }).blocked) fail('Connect or recover your selected Vault in Oge first. No MongoDB fallback was used.');
  return 'mongodb';
}

function present(note, github, includeContent = false) {
  return {
    id: github ? note.id : String(note._id),
    subjectSlug: github ? note.subjectId : note.subjectSlug,
    heading: note.heading, tags: note.tags || [],
    version: github ? note.sha : new Date(note.updatedAt || note.createdAt).toISOString(),
    ...(includeContent ? { answer: note.answer } : {}),
  };
}

function normalizeFields(args, previous) {
  return {
    heading: args.heading.trim(), answer: args.answer.trim(),
    tags: args.tags === undefined ? previous?.tags || [] :
      [...new Set(args.tags.map((tag) => tag.trim().toLowerCase()))],
  };
}

async function subjectExists(db, ownerId, slug, session) {
  if (!UUID.test(slug)) fail('Choose an existing subject ID.');
  const subject = await db.collection('subjects').findOne({ ownerId, slug, ...(session ? { vaultRetiredAt: { $exists: false } } : {}) }, { projection: { _id: 1 }, ...(session ? { session } : {}) });
  if (!subject) fail('Subject not found.');
}

function mongoId(id) {
  if (!/^[a-f0-9]{24}$/i.test(id)) fail('Invalid note ID.');
  return new ObjectId(id);
}

function vaultId(id) {
  if (!UUID.test(id)) fail('Invalid note ID.');
  return id.toLowerCase();
}

async function mongoRead(db, ownerId, id, session) {
  const note = await db.collection('notes').findOne({ ownerId, _id: mongoId(id) }, session ? { session } : {});
  if (!note) fail('Note not found.');
  return note;
}

// Internal service only. The MCP transport must verify the bearer
// token and construct principal from its stored grant, never request arguments.
export async function executeOgeNoteTool(db, principal, name, args, { createVaultClient = getVaultNoteClient, env = process.env } = {}) {
  const tool = validatePluginArguments(name, args);
  const scope = tool.securitySchemes[0].scopes[0];
  if (!principal || !Array.isArray(principal.scopes) || !principal.scopes.includes(scope)) fail('Authorization required.');
  const { ownerId, sessionVersion } = principal;
  const credential = { sessionVersion };
  const ownerFilter = ownerMutationFilter(ownerId, credential);
  if (typeof principal.grantHash !== 'string' || !/^[a-f0-9]{64}$/.test(principal.grantHash)) fail('Authorization required.');
  const grantFilter = () => ({ ...ownerFilter, 'ogePluginGrant.hash': principal.grantHash, 'ogePluginGrant.expiresAt': { $gt: new Date() }, 'ogePluginGrant.scopes': scope });
  const projection = { notesStorage: 1, vault: 1, vaultImportLock: 1 };
  const account = await db.collection('users').findOne(grantFilter(), { projection });
  if (!account) fail('Authorization expired or revoked. Reconnect ChatGPT.');
  const storage = pluginStorage(account, env);
  const github = storage === 'github';
  const subjectWrite = name === 'create_subject' || name === 'delete_subject';
  if (subjectWrite && !github) fail('Subject management in ChatGPT is available only with a connected GitHub Vault.');
  const rate = await checkRateLimit(db, { scope: 'oge-plugin-notes', identifier: ownerId, limit: 60, windowMs: 60000 });
  if (!rate.allowed) fail('Too many requests. Try again later.');
  if (!tool.annotations.readOnlyHint && !(await checkOwnerMutationLimit(db, ownerId, subjectWrite ? 'subjects' : 'notes')).allowed) fail(subjectWrite ? 'Too many subject changes. Try again later.' : 'Too many note changes. Try again later.');

  if (name === 'delete_subject') {
    if (env.OGE_CHATGPT_VAULT_EMPTY_SUBJECT_DELETE !== 'true') fail('Empty-subject deletion is not enabled on this deployment.');
    if (!UUID.test(args.subjectSlug)) fail('Choose an existing subject ID.');
    const client = await createVaultClient(db, { ownerId, sessionVersion }, { env, readOnly: true });
    const result = await retireEmptyVaultSubject(db, client, {
      ownerId, repoId: account.vault.repoId, installationId: account.vault.installationId,
      subjectId: args.subjectSlug,
    }, { credential, grantHash: principal.grantHash, confirmed: args.confirmed, expectedName: args.name, env });
    if (!result.retired) {
      if (result.reason === 'github-notes-exist') fail('Subject still contains ' + result.noteCount + ' GitHub note(s). Empty subjects only; no notes were deleted.');
      const messages = {
        'last-active-subject': 'Keep at least one active subject.',
        'subject-not-found-or-changed': 'Subject not found or name changed. List subjects again.',
        'pending-vault-drafts': 'Unsaved Vault drafts exist. Resolve them in Oge first.',
        'legacy-notes-present': 'Legacy notes still reference this subject. Resolve them in Oge first.',
        'subject-linked-to-learning-track': 'Unlink this subject from its learning track first.',
        'file-index-not-reconciled': 'Vault file metadata requires reconciliation in Oge.',
      };
      fail(messages[result.reason] || 'Subject deletion could not be safely verified. No GitHub notes were deleted. Check Oge before retrying.');
    }
    return { deleted: args.subjectSlug.toLowerCase(), recoverable: true, notesDeleted: 0, recoveryUrl: 'https://oge.noyau.in/vault/subjects/recovery' };
  }
  if (name === 'create_subject') {
    // Subjects are metadata rows even in GitHub Vault mode. Verify the
    // connected repository first, without requesting GitHub write access.
    if (account.vaultImportLock) fail('GitHub storage import or recovery is in progress. Resolve it in Oge before creating subjects.');
    await createVaultClient(db, { ownerId, sessionVersion }, { env, readOnly: true });
    const normalized = args.name.trim().replace(/\s+/g, ' ');
    if (!normalized || normalized.length > 60) fail('Subject name must be 1–60 characters.');
    try {
      return await withActiveOwnerMutation(db, ownerId, async (session) => {
        // The account-row transaction serializes against storage changes,
        // import locks and revocation. Never create a subject on a stale grant.
        const live = await db.collection('users').findOne(grantFilter(), { projection, session });
        if (!live) fail('Authorization expired or revoked. Reconnect ChatGPT.');
        if (pluginStorage(live, env) !== 'github' || live.vault.repoId !== account.vault.repoId || live.vault.installationId !== account.vault.installationId) fail('Storage connection changed. Reopen Oge.');
        if (live.vaultImportLock) fail('GitHub storage import or recovery is in progress. Resolve it in Oge before creating subjects.');
        const subjects = db.collection('subjects');
        if (await subjects.countDocuments({ ownerId }, { limit: 1000, session }) >= 1000) fail('Subject limit reached (1,000).');
        const existing = await subjects.findOne({ ownerId, name: normalized }, { projection: { _id: 1 }, session });
        if (existing) fail('That subject already exists.');
        const subject = { ownerId, slug: randomUUID(), name: normalized, createdAt: new Date(), updatedAt: new Date() };
        await subjects.insertOne(subject, { session });
        return { slug: subject.slug, name: subject.name };
      }, credential);
    } catch (error) {
      if (error?.code === 11000) fail('That subject already exists.');
      throw error;
    }
  }

  if (name === 'list_subjects') {
    const rows = await db.collection('subjects').find({ ownerId }, { projection: { _id: 0, slug: 1, name: 1, vaultRetiredAt: 1 } }).sort({ name: 1 }).limit(500).toArray();
    const visible = rows.filter(row => !row.vaultRetiredAt).map(({ slug, name }) => ({ slug, name }));
    const retired = rows.filter(row => row.vaultRetiredAt).map(({ slug, name }) => ({ slug, name }));
    return { subjects: visible, limited: rows.length === 500, ...(retired.length ? { retiredSubjects: retired, recoveryUrl: 'https://oge.noyau.in/vault/subjects/recovery' } : {}) };
  }
  const client = github ? await createVaultClient(db, { ownerId, sessionVersion }, { env, readOnly: tool.annotations.readOnlyHint }) : null;
  if (name === 'list_notes') {
    await subjectExists(db, ownerId, args.subjectSlug);
    if (github) {
      const page = await listVaultNotePage(client, { cursor: args.cursor || null, limit: PAGE_SIZE });
      return { notes: page.notes.filter(n => n.subjectId === args.subjectSlug).map(n => present(n, true)), nextCursor: page.nextCursor || null };
    }
    const offset = args.cursor === undefined ? 0 : Number(args.cursor);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000 || (args.cursor !== undefined && !/^\d+$/.test(args.cursor))) fail('Invalid note page cursor.');
    const rows = await db.collection('notes').find({ ownerId, subjectSlug: args.subjectSlug }, { projection: { _id: 1, subjectSlug: 1, heading: 1, tags: 1, updatedAt: 1, createdAt: 1 } }).sort({ updatedAt: -1, _id: 1 }).skip(offset).limit(PAGE_SIZE + 1).toArray();
    return { notes: rows.slice(0, PAGE_SIZE).map(n => present(n, false)), nextCursor: rows.length > PAGE_SIZE && offset < 10000 ? String(offset + PAGE_SIZE) : null };
  }
  if (name === 'get_note') {
    const note = github ? await readVaultNote(client, vaultId(args.id)) : await mongoRead(db, ownerId, args.id);
    return present(note, github, true);
  }

  if (github) {
    try {
      // Join the same owner-row fence as editor drafts so an import cannot
      // start during this write, and a retained recovery lock blocks it.
      return await withVaultOwnerDraftWrite(db, { ownerId, repoId: account.vault.repoId, sessionVersion }, async () => {
        const previous = name === 'create_note' ? null : await readVaultNote(client, vaultId(args.id));
        if (previous && previous.sha !== args.version) fail('Note changed. Read the latest version before editing or deleting.');
        const subject = previous?.subjectId || args.subjectSlug;
        await subjectExists(db, ownerId, subject);
        const action = name === 'create_note' ? 'create' : name === 'update_note' ? 'update' : 'delete';
        const operation = { action, ...(previous ? { id: previous.id, sha: previous.sha } : {}) };
        if (action !== 'delete') operation.note = { subjectId: subject, ...normalizeFields(args, previous), favorite: previous?.favorite || false, pinned: previous?.pinned === true };
        const result = await withVaultSubjectWrite(db, ownerId, subject, async () => {
          const live = await db.collection('users').findOne(grantFilter(), { projection });
          if (!live) fail('Authorization expired or revoked. Reconnect ChatGPT.');
          if (pluginStorage(live, env) !== 'github' || live.vault.repoId !== account.vault.repoId || live.vault.installationId !== account.vault.installationId) fail('Storage connection changed. Reopen Oge.');
          if (previous) {
            // A pending encrypted draft can be newer than the GitHub SHA.
            // Inspect only its identity; never read or return draft content.
            const pending = await db.collection('vault_drafts').findOne({
              ownerId, repoId: live.vault.repoId, noteId: previous.id,
            }, { projection: { _id: 1 } });
            if (pending) fail('Unsaved edits exist in Oge. Save or resolve them before changing this note from ChatGPT.');
          }
          return commitVaultNoteBatch(client, [operation]);
        });
        return action === 'delete' ? { deleted: previous.id } : present(result.results[0], true, true);
      });
    } catch (error) {
      if (error.name === 'VaultGitHubError' && error.message === 'vault-import-draft-write-blocked')
        fail('GitHub storage import or recovery is in progress. Resolve it in Oge before changing notes from ChatGPT.');
      throw error;
    }
  }

  return withActiveOwnerMutation(db, ownerId, async (session) => {
    const live = await db.collection('users').findOne(grantFilter(), { projection, session });
    if (!live) fail('Authorization expired or revoked. Reconnect ChatGPT.');
    if (pluginStorage(live, env) !== 'mongodb') fail('Storage changed. Reopen Oge.');
    const collection = db.collection('notes');
    if (name === 'create_note') {
      await subjectExists(db, ownerId, args.subjectSlug, session);
      const now = new Date();
      const note = { ownerId, subjectSlug: args.subjectSlug, ...normalizeFields(args), favorite: false, pinned: false, createdAt: now, updatedAt: now, revisions: [] };
      const inserted = await collection.insertOne(note, { session });
      return present({ ...note, _id: inserted.insertedId }, false, true);
    }
    const previous = await mongoRead(db, ownerId, args.id, session);
    if (present(previous, false).version !== args.version) fail('Note changed. Read the latest version first.');
    const filter = { _id: previous._id, ownerId };
    if (name === 'delete_note') {
      const result = await collection.deleteOne(filter, { session });
      if (result.deletedCount !== 1) fail('Note not found.');
      return { deleted: args.id };
    }
    const updatedAt = new Date(Math.max(Date.now(), new Date(previous.updatedAt || previous.createdAt).getTime() + 1));
    const result = await collection.findOneAndUpdate(filter, {
      $set: { ...normalizeFields(args, previous), updatedAt },
      $push: { revisions: { $each: [{ heading: previous.heading, answer: previous.answer, savedAt: previous.updatedAt || previous.createdAt }], $slice: -20 } },
    }, { session, returnDocument: 'after' });
    if (!result) fail('Note not found.');
    return present(result, false, true);
  }, credential);
}
