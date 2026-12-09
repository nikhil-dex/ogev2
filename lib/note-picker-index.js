import { vaultNotesHead, vaultNoteFiles, readVaultNoteBlob } from './oge-vault-notes.js';
import { cachePickerTitles, pickerTitleKey } from './note-picker-titles.js';
import { compareNoteCreationDescending } from './oge-note-reader-sequence.js';

async function resolveNoteMetadata(db, client, ownerId, entries, { requireCreationDate = false } = {}) {
  const repoId = client.vault.repoId;
  const titles = db.collection('notePickerTitles');
  const result = [];
  for (let i = 0; i < entries.length; i += 200) {
    const batch = entries.slice(i, i + 200);
    const rows = await titles.find({ _id: { $in: batch.map(e => pickerTitleKey(ownerId, repoId, e.id)) } }).toArray();
    const known = new Map(rows.map(row => [row.id, row]));
    const missing = [];
    for (const entry of batch) {
      const row = known.get(entry.id);
      const validCreationDate = !requireCreationDate || Number.isFinite(Date.parse(row?.createdAt));
      if (row?.version === entry.version && validCreationDate) result.push(row);
      else missing.push(entry);
    }
    for (let j = 0; j < missing.length; j += 5) {
      const notes = await Promise.all(missing.slice(j, j + 5).map(e => readVaultNoteBlob(client, e.id, e.version)));
      await cachePickerTitles(db, ownerId, repoId, notes);
      for (const n of notes) result.push({ id: n.id, version: n.sha, subjectId: n.subjectId,
        heading: n.heading, updatedAt: n.updatedAt, createdAt: n.createdAt });
    }
  }
  return result;
}

// Use metadata for the exact blob versions in the current Vault snapshot.
export async function orderVaultFilesByCreation(db, client, ownerId, files, subject) {
  const entries = files.map(file => ({ id: file.path.slice(6, -5), version: file.sha }));
  const rows = await resolveNoteMetadata(db, client, ownerId, entries, { requireCreationDate: true });
  const filesById = new Map(entries.map(({ id }, index) => [id, files[index]]));
  const matching = subject ? rows.filter(row => row.subjectId === subject) : rows;
  return matching.sort(compareNoteCreationDescending).map(({ id }) => filesById.get(id));
}

// The manifest contains only ordered IDs and blob versions. Publish it after a
// complete scan of one immutable tree. Concurrent readers always check its head.
export async function indexedSubjectNotes(db, client, ownerId, subject, offset, selectedId) {
  const repoId = client.vault.repoId;
  const manifests = db.collection('notePickerManifests');
  const scope = { _id: JSON.stringify([ownerId, repoId]) };
  const head = await vaultNotesHead(client);
  const field = 'subjects.' + subject;
  const cached = await manifests.aggregate([{ $match: { ...scope, head, orderVersion: 2 } }, { $project: {
    page: { $slice: [{ $ifNull: ['$' + field, []] }, offset, 6] },
    ...(selectedId ? { selectedExists: { $in: [selectedId, { $ifNull: ['$' + field + '.id', []] }] } } : {}),
  } }]).next();

  let pageEntries = cached?.page || [];
  let selectedExists = cached?.selectedExists;
  if (!cached) {
    const files = await vaultNoteFiles(client, head);
    const entries = files.map(f => ({ id: f.path.slice(6, -5), version: f.sha }));
    const rows = await resolveNoteMetadata(db, client, ownerId, entries);
    rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id));
    const subjects = {};
    for (const { subjectId, id, version } of rows) (subjects[subjectId] ??= []).push({ id, version });
    await manifests.updateOne(scope, { $set: { ownerId, repoId, head, orderVersion: 2, subjects, indexedAt: new Date() } }, { upsert: true });
    const ordered = subjects[subject] || [];
    pageEntries = ordered.slice(offset, offset + 6);
    if (selectedId) selectedExists = ordered.some(entry => entry.id === selectedId);
  }
  const page = pageEntries.slice(0, 5);
  const rows = new Map((await resolveNoteMetadata(db, client, ownerId, page)).map(row => [row.id, row]));
  return { snapshot: head, notes: page.map(({ id, version }) => ({ id, version, heading: rows.get(id).heading })),
    hasMore: pageEntries.length > 5,
    ...(selectedId ? { selectedExists } : {}) };
}
