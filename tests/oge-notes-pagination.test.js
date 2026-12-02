import test from 'node:test';
import assert from 'node:assert/strict';
import { notesLibraryPage } from '../lib/oge-notes-pagination.js';

const makeNotes = count => Array.from({ length: count }, (_, index) => ({ id: index + 1 }));

test('Notes shows nine cards per page and clamps the current page after deletion', () => {
  const notes = makeNotes(19);
  const pages = [0, 1, 2].map(index => notesLibraryPage(notes, { index, order: [] }));
  assert.deepEqual(pages.map(page => page.pageNotes.length), [9, 9, 1]);
  assert.deepEqual(pages.flatMap(page => page.pageNotes), notes);
  const afterDelete = notesLibraryPage(notes.slice(0, 18), { index: 2, order: [] });
  assert.equal(afterDelete.pageIndex, 1);
  assert.deepEqual(afterDelete.pageNotes, notes.slice(9, 18));
});

test('Fetching Vault notes keeps previously displayed cards before new matches', () => {
  const first = makeNotes(9);
  const olderPage = { id: 10 };
  const sorted = [olderPage, ...first];
  const order = first.map(note => note.id);
  assert.deepEqual(notesLibraryPage(sorted, { index: 0, order }).pageNotes, first);
  assert.deepEqual(notesLibraryPage(sorted, { index: 1, order }).pageNotes, [olderPage]);
});
