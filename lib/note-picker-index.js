import { vaultNotesHead, vaultNoteFiles, readVaultNoteBlob } from './oge-vault-notes.js';
import { cachePickerTitles, pickerTitleKey } from './note-picker-titles.js';

// The manifest contains only ordered IDs and blob versions. Publish it after a
// complete scan of one immutable tree. Concurrent readers always check its head.
export async function indexedSubjectNotes(db, client, ownerId, subject, offset, selectedId) {
  const repoId = client.vault.repoId;
  const manifests = db.collection('notePickerManifests');
  const titles = db.collection('notePickerTitles');
  const scope = { _id: JSON.stringify([ownerId, repoId]) };
  const head = await vaultNotesHead(client);
  const field = 'subjects.' + subject;
  const cached = await manifests.aggregate([{ $match: { ...scope, head, orderVersion: 2 } }, { $project: {
    page: { $slice: [{ $ifNull: ['$' + field, []] }, offset, 6] },
    ...(selectedId ? { selectedExists: { $in: [selectedId, { $ifNull: ['$' + field + '.id', []] }] } } : {}),
  } }]).next();

  async function resolve(entries) {
    const result = [];
    for (let i = 0; i < entries.length; i += 200) {
      const batch = entries.slice(i, i + 200);
      const rows = await titles.find({ _id: { $in: batch.map(e => pickerTitleKey(ownerId, repoId, e.id)) } }).toArray();
      const known = new Map(rows.map(row => [row.id, row]));
      const missing = [];
      for (const entry of batch) {
        const row = known.get(entry.id);
        if (row?.version === entry.version) result.push(row);
        else missing.push(entry);
      }
      for (let j = 0; j < missing.length; j += 5) {
        const notes = await Promise.all(missing.slice(j, j + 5).map(e => readVaultNoteBlob(client, e.id, e.version)));
        await cachePickerTitles(db, ownerId, repoId, notes);
        for (const n of notes) result.push({ id: n.id, version: n.sha, subjectId: n.subjectId, heading: n.heading, updatedAt: n.updatedAt });
      }
    }
    return result;
  }

  let pageEntries = cached?.page || [];
  let selectedExists = cached?.selectedExists;
  if (!cached) {
    const files = await vaultNoteFiles(client, head);
    const entries = files.map(f => ({ id: f.path.slice(6, -5), version: f.sha }));
    const rows = await resolve(entries);
    rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id));
    const subjects = {};
    for (const { subjectId, id, version } of rows) (subjects[subjectId] ??= []).push({ id, version });
    await manifests.updateOne(scope, { $set: { ownerId, repoId, head, orderVersion: 2, subjects, indexedAt: new Date() } }, { upsert: true });
    const ordered = subjects[subject] || [];
    pageEntries = ordered.slice(offset, offset + 6);
    if (selectedId) selectedExists = ordered.some(entry => entry.id === selectedId);
  }
  const page = pageEntries.slice(0, 5);
  const rows = new Map((await resolve(page)).map(row => [row.id, row]));
  return { snapshot: head, notes: page.map(({ id, version }) => ({ id, version, heading: rows.get(id).heading })),
    hasMore: pageEntries.length > 5,
    ...(selectedId ? { selectedExists } : {}) };
}
