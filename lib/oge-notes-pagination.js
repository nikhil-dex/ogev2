export const NOTES_PER_PAGE = 9;

export function notesLibraryPage(sortedNotes, { index, order }) {
  let orderedNotes = sortedNotes;
  if (order.length) {
    const notesById = new Map(sortedNotes.map(note => [note.id, note]));
    orderedNotes = [];
    // Keep previously displayed cards in order when a GitHub scan adds notes.
    for (const id of order) {
      if (!notesById.has(id)) continue;
      orderedNotes.push(notesById.get(id));
      notesById.delete(id);
    }
    orderedNotes.push(...notesById.values());
  }
  const pageCount = Math.max(1, Math.ceil(orderedNotes.length / NOTES_PER_PAGE));
  const pageIndex = Math.min(index, pageCount - 1);
  const pageOffset = pageIndex * NOTES_PER_PAGE;
  const pageNotes = orderedNotes.slice(pageOffset, pageOffset + NOTES_PER_PAGE);
  return { orderedNotes, pageCount, pageIndex, pageOffset, pageNotes };
}
