import { createHash } from 'node:crypto';
import { getDatabase } from './mongodb.js';
import { tokenFilter, androidProfile } from './android-session.js';
import { ownerMutationFilter } from './active-owner-mutation.js';
import { readLimitedBody } from './read-limited-body.js';
import { checkOwnerMutationLimit } from './rate-limit.js';
import { vaultNotesAvailable } from './oge-vault-workspace-routing.js';
import { indexedSubjectNotes } from './note-picker-index.js';
import { getVaultNoteClient, readVaultNote, saveVaultNote, validatedNote } from './oge-vault-notes.js';
import { withVaultOwnerDraftWrite } from './oge-vault-import-fence.js';
import { withVaultSubjectWrite, VaultSubjectLockedError } from './oge-vault-subject-fence.js';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const error = (message, status) => json({ error: message }, status);
const present = n => ({ id: n.id, heading: n.heading, answer: n.answer, version: n.sha });

export async function androidNotes(request, write, { database = getDatabase, noteClient = getVaultNoteClient } = {}) {
  const filter = tokenFilter(request.headers.get('authorization'));
  if (!filter) return error('Sign in again.', 401);
  try {
    const db = await database();
    const grants = db.collection('androidLoginGrants');
    const grant = await grants.findOne(filter);
    if (!grant) return error('Sign in again.', 401);
    const ownerId = grant.owner, sessionVersion = grant.version;
    const account = await db.collection('users').findOne(ownerMutationFilter(ownerId, { sessionVersion }),
      { projection: { vault: 1, notesStorage: 1, onboardingComplete: 1 } });
    if (!account) return error('Sign in again.', 401);
    if (androidProfile(account).setupRequired || !vaultNotesAvailable(account))
      return error('Open Oge on your computer to check your Notes setup.', 403);
    const params = new URL(request.url).searchParams;
    const subjects = db.collection('subjects');
    const active = { ownerId, vaultRetiredAt: { $exists: false } };
    const repo = String(account.vault.repoId);
    if (!write && !params.has('subject')) {
      const rows = await subjects.find(active, { projection: { _id: 0, slug: 1, name: 1 } }).sort({ name: 1 }).toArray();
      return json({ subjects: rows, repo, draftScope: createHash('sha256').update(JSON.stringify([ownerId, sessionVersion, repo])).digest('hex') });
    }
    const subject = params.get('subject'), id = params.get('id');
    if (params.get('repo') !== repo) return error('Workspace changed. Reopen Notes.', 409);
    if (!uuid.test(subject || '') || ((id !== null || write) && !uuid.test(id || '')))
      return error('Invalid subject or note.', 400);
    if (!await subjects.findOne({ ...active, slug: subject }, { projection: { _id: 1 } }))
      return error('Subject unavailable.', 404);
    const client = await noteClient(db, { ownerId, sessionVersion }, { readOnly: !write });
    if (String(client.vault.repoId) !== repo) return error('Workspace changed. Reopen Notes.', 409);
    if (!id) {
      const offset = Number(params.get('offset') || 0);
      if (!Number.isSafeInteger(offset) || offset < 0) return error('Invalid page.', 400);
      return json(await indexedSubjectNotes(db, client, ownerId, subject, offset));
    }
    const current = await readVaultNote(client, id);
    if (current.subjectId !== subject) return error('Note unavailable in this subject.', 404);
    if (!write) return json(present(current));
    let data;
    try { data = JSON.parse(await readLimitedBody(request, 160 * 1024)); }
    catch (e) { return error('Invalid note data.', e.status || 400); }
    if (typeof data?.answer !== 'string' || !/^[a-f0-9]{40}$/.test(data.version || ''))
      return error('Invalid note text or version.', 400);
    let next;
    try { next = validatedNote({ ...current, answer: data.answer }, { id }); }
    catch { return error('Enter note text within the note size limit (20,000 characters).', 400); }
    // A lost response can safely be retried. Matching text needs no second write.
    if (current.answer === next.answer) return json(present(current));
    if (current.sha !== data.version) return error('This note changed on another device.', 409);
    if (!(await checkOwnerMutationLimit(db, ownerId, 'notes')).allowed) return error('Too many saves. Try again later.', 429);
    return await withVaultOwnerDraftWrite(db, { ownerId, repoId: account.vault.repoId, sessionVersion }, () =>
      withVaultSubjectWrite(db, ownerId, subject, async () => {
        if (!await grants.findOne(tokenFilter(request.headers.get('authorization')))) return error('Sign in again.', 401);
        if (await db.collection('vault_drafts').findOne({ ownerId, repoId: account.vault.repoId, noteId: id }, { projection: { _id: 1 } }))
          return error('Save or resolve the open website draft before retrying.', 409);
        const saved = await saveVaultNote(client, next, { id, sha: data.version, previous: current });
        return json(present(saved));
      }));
  } catch (e) {
    if (e instanceof VaultSubjectLockedError || e.message === 'vault-import-draft-write-blocked')
      return error('The workspace is busy. Try again later.', 409);
    if (e.status === 404) return error('Note unavailable.', 404);
    if ([409, 422].includes(e.status)) return error('Note or workspace changed. Reopen it to review.', 409);
    return error(write ? 'Save could not be confirmed.' : 'Notes are temporarily unavailable.', 503);
  }
}
