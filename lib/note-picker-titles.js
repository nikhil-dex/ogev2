// A row describes a verified GitHub blob. Only picker metadata belongs here.
export function pickerTitleKey(ownerId, repoId, id) {
  return JSON.stringify([ownerId, repoId, id]);
}

export async function cachePickerTitles(db, ownerId, repoId, notes) {
  if (!notes.length) return;
  await db.collection('notePickerTitles').bulkWrite(notes.map(note => ({
    updateOne: {
      filter: { _id: pickerTitleKey(ownerId, repoId, note.id) },
      update: { $set: { indexedAt: new Date(), ownerId, repoId, id: note.id, subjectId: note.subjectId,
        heading: note.heading, version: note.sha, updatedAt: note.updatedAt, createdAt: note.createdAt } },
      upsert: true,
    },
  })), { ordered: false, maxTimeMS: 1500 });
}
