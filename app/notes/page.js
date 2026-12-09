'use client';
import { sessionFetch, invalidateSessionCache, isSessionReadStale, readSessionViewState } from '../../lib/session-api-cache.js';
import { useSessionViewState, useSessionScroll } from '../components/use-session-view-state.js';
import { useSessionReadRefresh } from '../components/use-session-read-refresh.js';
import { ActionLoading, LoadingScreen } from '../components/loading-feedback.js';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import SiteNavbar from '../components/site-navbar';
import SubjectLearningPlaylists from '../components/subject-learning-playlists.js';
import VaultOfflineQueue from '../components/vault-offline-queue';
import { vaultOfflineQueueKey, enqueueVaultOfflineChange } from '../../lib/oge-vault-offline-queue.js';
import { markdownHtml } from '../../lib/markdown.js';
import { pendingCameraCount, cameraBlocks, attachmentImageUrl } from '../../lib/oge-note-attachments.js';
import NoteAttachments from '../components/note-attachments.js';
import { relatedNoteLinks } from '../../lib/oge-note-links.js';
import { scanAllVaultNoteLinks } from '../../lib/oge-vault-all-note-links.js';
import { compareNoteCreationDescending, compareNotes, readerSequenceForNote } from '../../lib/oge-note-reader-sequence.js';
import { notePdfFile, saveNotePdfToVault } from '../../lib/oge-note-pdf.js';
import GeminiNoteReview from '../components/gemini-note-review.js';
import { geminiDraftSnapshot, isGeminiSuggestionCurrent } from '../../lib/oge-gemini-review.js';
import ThemeToggle from '../components/theme-toggle';
import { loadVaultSearchPages } from '../../lib/oge-vault-search-pages.js';
import { NOTES_PER_PAGE, notesLibraryPage } from '../../lib/oge-notes-pagination.js';
import { vaultReadCacheKey, saveVaultReadCache, readVaultReadCache } from '../../lib/oge-vault-read-cache.js';
import { noteEditorFeedback, noteBodyMetrics } from '../../lib/oge-notes-editor-feedback.js';
import { vaultSaveFailureMessage } from '../../lib/oge-vault-save-feedback.js';
import { stageVaultFollowupSave, retireSubmittedVaultDraft } from '../../lib/oge-vault-followup-save.js';
import {
  isVaultNoteId, recentVaultNotesKey, readRecentVaultNoteIds,
  rememberRecentVaultNote, mergeRecentVaultNotes, findLinkedVaultNote,
} from '../../lib/oge-vault-recent-notes.js';

async function responseJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}

function savedLabel(value) {
  if (!value) return 'Just created';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently edited';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function NotesPage({
  notesApi = '/api/notes', vaultMode = false, hybridDrafts = false,
  vaultOwnerId = '', vaultRepoId = null, vaultTools = [],
}) {
  const [subjects, setSubjects] = useState([]);
  const [notes, setNotes] = useState([]);
  const [nextNotesCursor, setNextNotesCursor] = useState(null);
  const [pagination, setPagination] = useState({ scope: '', index: 0, order: [] });
  const [totalVaultNotes, setTotalVaultNotes] = useState(null);
  const [vaultLibraryTotal, setVaultLibraryTotal] = useState(null);
  const [loadedSubject, setLoadedSubject] = useState('');
  const [loadingMoreNotes, setLoadingMoreNotes] = useState(false);
  const [searchScanBusy, setSearchScanBusy] = useState(false);
  const [searchScanStatus, setSearchScanStatus] = useState('');
  const searchScanRef = useRef(null);
  const [activeSubject, setActiveSubject] = useSessionViewState(notesApi + ':activeSubject', '');
  const [playlistFilter, setPlaylistFilter] = useState(null);
  const currentPlaylistFilter = playlistFilter?.subjectSlug === activeSubject ? playlistFilter : null;
  const [query, setQuery] = useSessionViewState(notesApi + ':query', '');
  const [globalSearch, setGlobalSearch] = useSessionViewState(notesApi + ':globalSearch', false);
  const [favoritesOnly, setFavoritesOnly] = useSessionViewState(notesApi + ':favoritesOnly', false);
  const [pinnedOnly, setPinnedOnly] = useSessionViewState(notesApi + ':pinnedOnly', false);
  const [selectedTag, setSelectedTag] = useSessionViewState(notesApi + ':selectedTag', '');
  const [sortOrder, setSortOrder] = useSessionViewState(
    notesApi + (vaultMode ? ':librarySortOrder' : ':sortOrder'),
    vaultMode ? 'created-desc' : 'latest',
  );
  const creationOrder = vaultMode && sortOrder === 'created-desc';
  const scopedCreationOrder = creationOrder && !globalSearch;
  const pageOrderQuery = creationOrder ? '&order=created-desc' : '';
  const [loading, setLoading] = useState(true);
  const [hydratingRecent, setHydratingRecent] = useState(false);
  useSessionScroll(notesApi, !loading, 'note');
  const [offlineReadOnly, setOfflineReadOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [noteDialog, setNoteDialog] = useState(false);
  const [editingId, setEditingId] = useState('');
  const editingNoteRef = useRef(null);
  const [readerNote, setReaderNote] = useState(null);
  // An extension link opens the reader once per page visit. Re-loading the
  // Note list after editing must not reopen it unexpectedly.
  const openedDeepLinkRef = useRef(null);
  const [heading, setHeading] = useState('');
  const [answer, setAnswer] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [showSubjectForm, setShowSubjectForm] = useState(false);
  const subjectInputRef = useRef(null);
  const createNoteAfterSubjectRef = useRef(false);
  const [subjectSaving, setSubjectSaving] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [savingReaderPdf, setSavingReaderPdf] = useState(false);
  const readerSwipeRef = useRef(null);
  const linkScanRef = useRef(null);
  const [linkScan, setLinkScan] = useState(null);
  const [linkScanBusy, setLinkScanBusy] = useState(false);
  const [linkScanProgress, setLinkScanProgress] = useState('');
  const [preview, setPreview] = useState(false);
  const [answerFullscreen, setAnswerFullscreen] = useState(false);
  const [draftStatus, setDraftStatus] = useState('');
  const [aiCleanupBusy, setAiCleanupBusy] = useState(false);
  const [geminiSuggestion, setGeminiSuggestion] = useState(null);
  const geminiRequestRef = useRef(null);
  const answerRef = useRef(null);
  const headingRef = useRef(null);
  const editorInitialRef = useRef(null);
  const [editorBaseline, setEditorBaseline] = useState(null);
  const hybridRevisionRef = useRef(0);
  const hybridPendingRef = useRef(Promise.resolve());
  const hybridGenerationRef = useRef(0);
  const [hybridReady, setHybridReady] = useState(false);
  const [newDraftId, setNewDraftId] = useState('');
  const [hybridError, setHybridError] = useState('');
  const [hybridRetryToken, setHybridRetryToken] = useState(0);
  const hybridConflictRef = useRef(false);
  // Track the latest rendered editor content, not a stale async Save closure.
  // Edits made while a GitHub request is in flight must never be discarded.
  const liveEditorRef = useRef(null);
  useEffect(() => {
    liveEditorRef.current = { heading, answer, tagsText, activeSubject, editingId, newDraftId };
  }, [heading, answer, tagsText, activeSubject, editingId, newDraftId]);

  // Browser connection events are hints, not proof that the server is up.
  // Retry only the latest editor snapshot; conflict errors require explicit
  // recovery rather than auto-overwriting a different device's draft.
  useEffect(() => {
    if (!hybridDrafts) return undefined;
    const resume = () => {
      if (hybridConflictRef.current) return;
      setHybridError('');
      setHybridRetryToken((token) => token + 1);
    };
    window.addEventListener('online', resume);
    return () => window.removeEventListener('online', resume);
  }, [hybridDrafts]);

  const hybridKey = (id) => 'oge-hybrid-draft:v1:' + encodeURIComponent(vaultOwnerId) +
    ':' + vaultRepoId + ':' + id;

  const newDraftPointerKey = (subjectId) => 'oge-hybrid-new:v1:' +
    encodeURIComponent(vaultOwnerId) + ':' + vaultRepoId + ':' + subjectId;

  async function recoverNewHybridDraft(subjectId, generation) {
    try {
      const response = await responseJson(await fetch(
        '/api/vault/drafts?new=true&subject=' + encodeURIComponent(subjectId),
        { cache: 'no-store' },
      ));
      if (generation !== hybridGenerationRef.current) return;
      const items = response.items || [];
      if (!Array.isArray(items)) throw new Error('Invalid draft recovery response.');
      // A browser-only draft may not have reached MongoDB before a reload.
      let localId = null;
      try { localId = window.sessionStorage.getItem(newDraftPointerKey(subjectId)); }
      catch { /* Storage can be disabled. */ }
      if (localId && !items.some((item) => item.id === localId)) {
        try {
          const local = JSON.parse(window.sessionStorage.getItem(hybridKey(localId)) || 'null')?.draft;
          if (local?.subjectId === subjectId && local?.baseSha === null)
            items.unshift({ id: localId, revision: 0, draft: local });
        } catch { /* Corrupt local data is never trusted. */ }
      }
      if (items.length > 0) {
        // Multiple uncommitted notes may coexist. Never discard or silently
        // overwrite one: ask which draft the user wants to resume.
        const selection = items.length === 1 ? '1' : window.prompt(
          'Found ' + items.length + ' unfinished notes. Enter a number (1–' +
          items.length + ') to recover, or Cancel for a new note.',
          '1',
        );
        const index = Number(selection) - 1;
        if (selection !== null && Number.isInteger(index) && index >= 0 && index < items.length) {
          const item = items[index];
          if (item.draft.baseSha === null && item.draft.subjectId === subjectId &&
              window.confirm('Restore this unfinished note?')) {
            setNewDraftId(item.id);
            hybridRevisionRef.current = item.revision;
            setHeading(item.draft.heading);
            setAnswer(item.draft.answer);
            setTagsText(item.draft.tags.join(', '));
            setDraftStatus('Recovered draft — press Save to keep your changes');
          }
        }
      }
      if (response.limited) setHybridError(
        'More unfinished drafts may exist. Contact support before assuming older drafts are gone.');
    } catch (err) {
      if (generation !== hybridGenerationRef.current) return;
      // Recover the browser-only draft even when GitHub/MongoDB cannot be
      // reached. Never overwrite its data with a newly generated empty note.
      try {
        const localId = window.sessionStorage.getItem(newDraftPointerKey(subjectId));
        const local = localId &&
          JSON.parse(window.sessionStorage.getItem(hybridKey(localId)) || 'null')?.draft;
        if (local?.subjectId === subjectId && local.baseSha === null &&
            window.confirm('Server recovery unavailable. Restore the browser draft?')) {
          setNewDraftId(localId);
          hybridRevisionRef.current = 0;
          setHeading(local.heading);
          setAnswer(local.answer);
          setTagsText(local.tags.join(', '));
          setDraftStatus('Local draft recovered — Save when online');
        }
      } catch { /* Keep the editor available for a manual final Save. */ }
      setHybridError('Server draft recovery unavailable. Browser drafts may be incomplete; save your note when possible.');
    } finally {
      if (generation === hybridGenerationRef.current) setHybridReady(true);
    }
  }

  async function recoverHybridDraft(note, generation) {
    setHybridReady(false);
    setHybridError('');
    hybridRevisionRef.current = 0;
    try {
      const response = await responseJson(await fetch(
        '/api/vault/drafts?id=' + encodeURIComponent(note.id), { cache: 'no-store' },
      ));
      if (generation !== hybridGenerationRef.current) return;
      hybridRevisionRef.current = response.item?.revision || 0;
      let local = null;
      try { local = JSON.parse(window.sessionStorage.getItem(hybridKey(note.id)) || 'null')?.draft; }
      catch { /* The browser copy is best-effort. */ }
      const remote = response.item?.draft || null;
      // Never silently discard a newer local edit when the server has an
      // older autosave. The browser copy takes priority only after the user
      // explicitly approves it.
      const differentCopies = local && remote &&
        JSON.stringify(local) !== JSON.stringify(remote);
      const recovered = differentCopies &&
        window.confirm('Browser and server drafts differ. Review the browser copy first?')
        ? local : (remote || local);
      if (recovered && recovered.subjectId === note.subjectSlug &&
          recovered.baseSha === note.sha &&
          window.confirm('An unsynced draft exists. Restore these changes?')) {
        setHeading(recovered.heading);
        setAnswer(recovered.answer);
        setTagsText(recovered.tags.join(', '));
        setDraftStatus('Recovered draft — press Save to keep your changes');
      } else if (recovered && recovered.baseSha !== note.sha) {
        setHybridError('Unsynced draft has a different saved version. Preserve and review it before editing.');
      }
    } catch (err) {
      if (generation !== hybridGenerationRef.current) return;
      // A server outage must not hide a browser copy of this existing note.
      try {
        const local = JSON.parse(window.sessionStorage.getItem(hybridKey(note.id)) || 'null')?.draft;
        if (local && local.subjectId === note.subjectSlug && local.baseSha === note.sha &&
            window.confirm('Draft server unavailable. Restore this browser copy?')) {
          setHeading(local.heading);
          setAnswer(local.answer);
          setTagsText(local.tags.join(', '));
          setDraftStatus('Browser draft recovered — Save when online');
        }
      } catch { /* Keep local storage untouched on malformed data. */ }
      setHybridError(err.message || 'Draft recovery unavailable. Browser copy may still exist.');
    } finally {
      if (generation === hybridGenerationRef.current) setHybridReady(true);
    }
  }


  const rememberSavedNote = (id) => {
    if (!vaultMode || !isVaultNoteId(id)) return;
    try {
      rememberRecentVaultNote(window.localStorage,
        recentVaultNotesKey(vaultOwnerId, vaultRepoId), id);
    } catch { /* Browser storage is optional; GitHub Save already succeeded. */ }
  };

  const listReadEpoch = useRef(0);
  const expandedLibrary = useRef(false);
  const listWrites = useRef(0);
  const baseNotesListPath = vaultMode ? notesApi + '?paged=true&limit=20' : notesApi;
  const unscopedNotesPath = baseNotesListPath + pageOrderQuery;
  const subjectQuery = scopedCreationOrder && loadedSubject
    ? '&subject=' + encodeURIComponent(loadedSubject) : '';
  const notesListPath = unscopedNotesPath + subjectQuery;
  const load = useCallback(async (preferredSubject = '', initialVisit = false) => {
    const epoch = ++listReadEpoch.current;
    const selectSubject = (available, current, linkedSubject) => {
      const requestedSubject = new URLSearchParams(window.location.search).get('subject');
      return [preferredSubject, linkedSubject, requestedSubject, current].find(slug =>
        available.some(subject => subject.slug === slug)) || available[0]?.slug || '';
    };
    expandedLibrary.current = false;
    setHydratingRecent(false);
    // A saved change or Refresh invalidates previous GitHub page cursors.
    // Abort in-progress read-only searches before replacing the list.
    searchScanRef.current?.abort();
    searchScanRef.current = null;
    setSearchScanBusy(false);
    setSearchScanStatus('');
    setLoadingMoreNotes(false);
    setLoading(true);
    setError('');
    try {
      let recentIds = [];
      if (vaultMode && !creationOrder) {
        // The other sort modes still read GitHub's UUID-ordered pages.
        try {
          const key = recentVaultNotesKey(vaultOwnerId, vaultRepoId);
          recentIds = readRecentVaultNoteIds(window.localStorage, key);
        } catch { /* private storage disabled: normal pagination still works */ }
      }
      const linkId = vaultMode ? new URLSearchParams(window.location.search).get('note') : null;
      if (isVaultNoteId(linkId)) {
        recentIds = [linkId.toLowerCase(), ...recentIds.filter(id => id !== linkId.toLowerCase())]
          .slice(0, 5);
      }
      const hasDirectLink = isVaultNoteId(linkId);
      const useStale = initialVisit && !hasDirectLink;
      const readSubjects = sessionFetch('/api/subjects', { cache: 'no-store' }, { stale: useStale }).then(responseJson);
      const readList = path => sessionFetch(path, { cache: 'no-store' },
        { stale: useStale, force: hasDirectLink }).then(responseJson);
      let listPath = unscopedNotesPath;
      let subjectScope = '';
      let linked = null;
      let subjectList;
      let response;
      if (scopedCreationOrder) {
        const remembered = readSessionViewState(notesApi + ':activeSubject');
        const requested = preferredSubject || new URLSearchParams(window.location.search).get('subject') || remembered;
        const prefetchedPath = !hasDirectLink && isVaultNoteId(requested)
          ? unscopedNotesPath + '&subject=' + encodeURIComponent(requested) : '';
        const prefetchedList = prefetchedPath ? Promise.allSettled([readList(prefetchedPath)]) : null;
        const readLinked = hasDirectLink
          ? fetch(notesApi + '?id=' + encodeURIComponent(linkId.toLowerCase()), { cache: 'no-store' })
            .then(responseJson).catch(() => null)
          : null;
        [subjectList, linked] = await Promise.all([readSubjects, readLinked]);
        if (epoch !== listReadEpoch.current) return;
        subjectScope = selectSubject(subjectList, remembered, linked?.subjectSlug);
        if (subjectScope) listPath += '&subject=' + encodeURIComponent(subjectScope);
        if (prefetchedList && listPath === prefetchedPath) {
          const [result] = await prefetchedList;
          if (result.status === 'rejected') throw result.reason;
          response = result.value;
        } else {
          response = await readList(listPath);
        }
        recentIds = [];
      } else {
        [subjectList, response] = await Promise.all([readSubjects, readList(listPath)]);
      }
      const noteList = vaultMode ? response.notes : response;
      if (!Array.isArray(noteList)) throw new Error('Invalid notes response.');
      if (epoch !== listReadEpoch.current) return;
      const missingRecentIds = recentIds.filter(id => id === linkId?.toLowerCase() || !noteList.some(note => note.id === id));
      // Render the list first on ordinary revisits; direct links still wait
      // for an authenticated detail read. Never overwrite an editor opened
      // while these extra reads are pending.
      if (useStale && missingRecentIds.length) {
        setHydratingRecent(true);
        setSubjects(subjectList);
        setNotes(noteList);
        setOfflineReadOnly(vaultMode && !navigator.onLine);
        setNextNotesCursor(vaultMode ? response.nextCursor || null : null);
        setTotalVaultNotes(vaultMode ? response.total : null);
        setActiveSubject(current => selectSubject(subjectList, current));
        setLoading(false);
      }
      const recentResults = await Promise.allSettled(missingRecentIds.map(async id =>
        responseJson(await fetch(notesApi + '?id=' + encodeURIComponent(id), { cache: 'no-store' }))));
      setHydratingRecent(false);
      if (epoch !== listReadEpoch.current) return;
      const recentNotes = recentResults.filter((result) => result.status === 'fulfilled')
        .map((result) => result.value);
      const loadedNotes = vaultMode && !creationOrder
        ? mergeRecentVaultNotes(noteList, recentNotes) : noteList;
      setSubjects(subjectList);
      setNotes(loadedNotes);
      setOfflineReadOnly(vaultMode && !navigator.onLine);
      if (vaultMode && navigator.onLine && !isSessionReadStale(listPath)) {
        try {
          const key = vaultReadCacheKey(vaultOwnerId, vaultRepoId);
          const previous = subjectScope ? readVaultReadCache(window.localStorage, key)?.notes || [] : [];
          const cachedNotes = subjectScope ? mergeRecentVaultNotes(
            previous.filter(note => note.subjectSlug !== subjectScope), loadedNotes,
          ) : loadedNotes;
          saveVaultReadCache(window.localStorage, key, subjectList, cachedNotes);
          saveVaultReadCache(window.sessionStorage, key, subjectList, cachedNotes);
        } catch { /* Browser cache is optional. */ }
      }
      setNextNotesCursor(vaultMode ? response.nextCursor || null : null);
      setTotalVaultNotes(vaultMode ? response.total : null);
      setVaultLibraryTotal(vaultMode ? response.libraryTotal ?? response.total : null);
      setLoadedSubject(subjectScope);
      const direct = linked || findLinkedVaultNote(linkId, recentNotes) || findLinkedVaultNote(linkId, loadedNotes);
      setActiveSubject(current => subjectScope || selectSubject(subjectList, current, direct?.subjectSlug));
      if (direct && openedDeepLinkRef.current !== direct.id) {
        // The link must open the Note itself, not just switch to its
        // subject or show its card in the library.
        openedDeepLinkRef.current = direct.id;
        setShareMenuOpen(false);
        setReaderNote(direct);
      } else if (isVaultNoteId(linkId) && !direct &&
          openedDeepLinkRef.current !== linkId.toLowerCase()) {
        // Could be a deleted Note, a revoked GitHub connection, or a
        // temporary provider read error; do not falsely claim deletion.
        setError('Could not open the linked Note. Refresh or check your connection.');
      }
    } catch (err) {
      if (epoch !== listReadEpoch.current) return;
      let cached = null;
      if (vaultMode) {
        try {
          const key = vaultReadCacheKey(vaultOwnerId, vaultRepoId);
          cached = readVaultReadCache(window.localStorage, key) ||
            readVaultReadCache(window.sessionStorage, key);
        } catch { /* No owner-scoped offline cache available. */ }
      }
      if (cached) {
        setSubjects(cached.subjects);
        setNotes(cached.notes);
        setActiveSubject(current => selectSubject(cached.subjects, current));
        setNextNotesCursor(null);
        setTotalVaultNotes(null);
        setVaultLibraryTotal(null);
        setLoadedSubject('');
        setOfflineReadOnly(true);
        setError('Showing cached Notes. Save changes locally, then reconnect and review pending edits before syncing online.');
      } else {
        setError(err.message || 'Could not load your notes.');
      }
    } finally {
      if (epoch === listReadEpoch.current) { setLoading(false); setHydratingRecent(false); }
    }
  }, [notesApi, unscopedNotesPath, creationOrder, scopedCreationOrder, vaultMode, vaultOwnerId, vaultRepoId, setActiveSubject]);

  // Only refresh the initial list window. Do not replace a reader, editor,
  // or a larger paginated/search result while the user is working.
  const refreshLibrary = useCallback(async (_silent, isActive, confirmedNote) => {
    if (expandedLibrary.current || listWrites.current) return;
    const epoch = listReadEpoch.current;
    const [subjectList, result] = await Promise.all([
      sessionFetch('/api/subjects', { cache: 'no-store' }, { force: true }).then(responseJson),
      sessionFetch(notesListPath, { cache: 'no-store' }, { force: true }).then(responseJson),
    ]);
    if (!isActive() || epoch !== listReadEpoch.current || expandedLibrary.current || listWrites.current) return;
    const list = vaultMode ? result.notes : result;
    if (!Array.isArray(list) || !Array.isArray(subjectList)) return;
    if (subjectQuery && !subjectList.some(subject => subject.slug === loadedSubject)) return load();
    let refreshedNotes = list;
    if (vaultMode && !creationOrder) {
      let recentIds = [];
      try {
        const key = recentVaultNotesKey(vaultOwnerId, vaultRepoId);
        recentIds = readRecentVaultNoteIds(window.localStorage, key);
      } catch { /* Recent-note hints are optional. */ }
      const missing = recentIds.filter(id => id !== confirmedNote?.id && !list.some(note => note.id === id));
      const results = await Promise.allSettled(missing.map(async id =>
        responseJson(await fetch(notesApi + '?id=' + encodeURIComponent(id), { cache: 'no-store' }))));
      if (!isActive() || epoch !== listReadEpoch.current || expandedLibrary.current || listWrites.current) return;
      const recent = results.filter(item => item.status === 'fulfilled').map(item => item.value);
      if (confirmedNote && !list.some(item => item.id === confirmedNote.id)) recent.unshift(confirmedNote);
      refreshedNotes = mergeRecentVaultNotes(list, recent);
    }
    setSubjects(subjectList);
    setNotes(refreshedNotes);
    setNextNotesCursor(vaultMode ? result.nextCursor || null : null);
    setTotalVaultNotes(vaultMode ? result.total : null);
    setVaultLibraryTotal(vaultMode ? result.libraryTotal ?? result.total : null);
    setActiveSubject(current => subjectList.some(subject => subject.slug === current) ? current : subjectList[0]?.slug || '');
    setOfflineReadOnly(false);
  }, [notesApi, notesListPath, creationOrder, subjectQuery, loadedSubject, load, vaultMode, vaultOwnerId, vaultRepoId, setActiveSubject]);
  useSessionReadRefresh(refreshLibrary, notesListPath,
    !loading && !saving && !noteDialog && !readerNote && !subjectSaving &&
    !showSubjectForm && !loadingMoreNotes && !searchScanBusy && !linkScanBusy && !hydratingRecent);

  async function loadMoreVaultNotes() {
    if (!vaultMode || !nextNotesCursor || loadingMoreNotes || loading || searchScanBusy) return;
    const epoch = ++listReadEpoch.current;
    expandedLibrary.current = true;
    setLoadingMoreNotes(true);
    setError('');
    try {
      const page = await responseJson(await fetch(
        notesListPath + '&cursor=' + encodeURIComponent(nextNotesCursor),
        { cache: 'no-store' },
      ));
      if (epoch !== listReadEpoch.current) return;
      if (!Array.isArray(page.notes)) throw new Error('Invalid notes page.');
      setNotes((existing) => {
        const seen = new Set(existing.map((note) => note.id));
        return [...existing, ...page.notes.filter((note) => !seen.has(note.id))];
      });
      setNextNotesCursor(page.nextCursor || null);
      setTotalVaultNotes(page.total);
    } catch (err) {
      if (epoch !== listReadEpoch.current) return;
      setError(err.message === 'vault-page-stale'
        ? 'notes changed while loading. Refresh the list after saving your draft.'
        : err.message || 'Could not load more notes.');
    } finally {
      if (epoch === listReadEpoch.current) setLoadingMoreNotes(false);
    }
  }

  async function scanRemainingVaultNotes({ subjectOnly = false, pageTarget } = {}) {
    // The first Vault page may omit this subject. Search later pages
    // without requiring the user to know a heading.
    if (!vaultMode || (pageTarget === undefined && !subjectOnly && !query.trim()) ||
        (subjectOnly && !activeSubject) || !nextNotesCursor || loading ||
        loadingMoreNotes || searchScanBusy || saving || noteDialog) return;
    listReadEpoch.current++;
    expandedLibrary.current = true;
    const targetSubject = subjectOnly ? activeSubject : null;
    let foundSubjectNote = false;
    const matchingIds = new Set(visibleNotes.map(note => note.id));
    const enoughForPage = () => pageTarget !== undefined && matchingIds.size >= pageTarget;
    const controller = new AbortController();
    searchScanRef.current = controller;
    setSearchScanBusy(true);
    setSearchScanStatus(pageTarget !== undefined ? 'Looking for more matching notes…' : subjectOnly
      ? 'Finding older Notes for this subject…'
      : 'Searching additional Notes…');
    setError('');
    try {
      const result = await loadVaultSearchPages({
        cursor: nextNotesCursor,
        shouldStop: () => controller.signal.aborted || foundSubjectNote || enoughForPage(),
        fetchPage: async (cursor) => responseJson(await sessionFetch(
          notesApi + '?paged=true&limit=25' + pageOrderQuery + subjectQuery + '&cursor=' + encodeURIComponent(cursor),
          { cache: 'no-store', signal: controller.signal },
        )),
        onPage: (incoming, page) => {
          if (controller.signal.aborted) return;
          if (pageTarget !== undefined) {
            for (const note of incoming) {
              if (matchesLibraryFilters(note)) matchingIds.add(note.id);
            }
          }
          if (targetSubject)
            foundSubjectNote = incoming.some((note) => note.subjectSlug === targetSubject);
          setNotes((existing) => {
            const seen = new Set(existing.map((note) => note.id));
            return [...existing, ...incoming.filter((note) => !seen.has(note.id))];
          });
          setNextNotesCursor(page.nextCursor);
          setTotalVaultNotes(page.total);
        },
      });
      if (searchScanRef.current !== controller) return;
      if (pageTarget !== undefined) {
        setSearchScanStatus(enoughForPage() ? '' : result.complete
          ? 'All matching notes are loaded.'
          : 'Select Next to continue looking for matching notes.');
        return matchingIds.size;
      }
      setSearchScanStatus(foundSubjectNote
        ? 'Found older Notes for this subject. Load more if you need the rest.'
        : result.stopped
          ? 'Search paused. You can continue from the next page.'
          : result.complete
            ? subjectOnly
              ? 'All Notes checked. There are no older Notes for this subject.'
              : 'All Notes loaded. Search now covers all your notes.'
            : subjectOnly
              ? 'Checked ' + result.loaded + ' more Notes. Select Find older Notes again to continue.'
              : 'Loaded ' + result.loaded + ' more notes. Select Continue search to scan the rest.');
    } catch (err) {
      if (searchScanRef.current !== controller || controller.signal.aborted) return;
      setSearchScanStatus('Search stopped at the last loaded page.');
      setError(err.message === 'vault-page-stale'
        ? 'Your Notes changed while searching. Refresh your library to restart.'
        : err.message || 'Could not load the remaining Notes.');
    } finally {
      if (searchScanRef.current === controller) {
        searchScanRef.current = null;
        setSearchScanBusy(false);
      }
    }
  }

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load('', true); });
    return () => { active = false; listReadEpoch.current++; };
  }, [load]);

  useEffect(() => {
    if (!vaultMode || !readerNote || !subjects.length) return;
    try {
      const key = vaultReadCacheKey(vaultOwnerId, vaultRepoId);
      const saved = readVaultReadCache(window.localStorage, key);
      const otherNotes = saved?.notes || notes;
      saveVaultReadCache(window.localStorage, key, subjects,
        [readerNote, ...otherNotes.filter((note) => note.id !== readerNote.id)]);
    } catch { /* Offline cache remains optional. */ }
  }, [vaultMode, vaultOwnerId, vaultRepoId, readerNote, subjects, notes]);

  useEffect(() => {
    if (loading || !subjects.some(subject => subject.slug === activeSubject)) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('subject') === activeSubject) return;
    url.searchParams.set('subject', activeSubject);
    window.history.replaceState(window.history.state, '', url);
  }, [activeSubject, loading, subjects]);

  const availableTags = useMemo(
    () => [...new Set(notes.flatMap((note) => Array.isArray(note.tags) ? note.tags : []))].sort(),
    [notes],
  );

  function matchesLibraryFilters(note) {
    const needle = query.trim().toLocaleLowerCase();
    return (globalSearch || !activeSubject || note.subjectSlug === activeSubject) &&
      (globalSearch || !currentPlaylistFilter || currentPlaylistFilter.noteIds.includes(String(note.id))) &&
      (!needle || (note.heading + ' ' + note.answer + ' ' + (note.tags || []).join(' ')).toLocaleLowerCase().includes(needle)) &&
      (!favoritesOnly || note.favorite) && (!pinnedOnly || note.pinned) &&
      (!selectedTag || (note.tags || []).includes(selectedTag));
  }
  const visibleNotes = notes.filter(matchesLibraryFilters)
    .sort((a, b) => compareNotes(a, b, sortOrder));
  const paginationScope = JSON.stringify([activeSubject, query, globalSearch, favoritesOnly,
    pinnedOnly, selectedTag, sortOrder, currentPlaylistFilter?.noteIds]);
  const libraryPage = pagination.scope === paginationScope
    ? pagination : { scope: paginationScope, index: 0, order: [] };
  const { orderedNotes, pageCount, pageIndex, pageOffset, pageNotes } =
    notesLibraryPage(visibleNotes, libraryPage);
  const canScanNext = vaultMode && Boolean(nextNotesCursor);
  const pageBusy = loading || loadingMoreNotes || searchScanBusy || saving || noteDialog;

  async function nextLibraryPage() {
    if (pageBusy) return;
    if (pageIndex + 1 < pageCount) {
      setPagination({ ...libraryPage, index: pageIndex + 1 });
      return;
    }
    if (!canScanNext) return;
    const nextOffset = pageOffset + NOTES_PER_PAGE;
    const previousPage = { ...libraryPage, index: pageIndex,
      order: creationOrder ? [] : orderedNotes.map(note => note.id) };
    setPagination(previousPage);
    const count = await scanRemainingVaultNotes({ pageTarget: nextOffset + 1 });
    if (pageNotes.length === NOTES_PER_PAGE && count > nextOffset) {
      setPagination(current => current === previousPage
        ? { ...current, index: pageIndex + 1 } : current);
    }
  }

  const readerSequence = readerSequenceForNote(readerNote, visibleNotes, notes, sortOrder);
  const readerIndex = readerNote ? readerSequence.findIndex((note) => note.id === readerNote.id) : -1;
  const readerLinks = linkScan?.complete && linkScan.noteId === readerNote?.id
    ? linkScan : relatedNoteLinks(readerNote, notes, { allSubjects: true });
  function stopLinkScan() {
    linkScanRef.current?.abort();
    linkScanRef.current = null;
    setLinkScanBusy(false);
  }
  function moveReaderNote(step) {
    const next = readerSequence[readerIndex + step];
    if (!next) return;
    stopLinkScan();
    setReaderNote(next);
    setShareMenuOpen(false);
  }
  async function openRelatedNote(note) {
    stopLinkScan();
    try {
      const current = vaultMode
        ? await responseJson(await fetch(notesApi + '?id=' + encodeURIComponent(note.id),
          { cache: 'no-store' }))
        : note;
      setReaderNote(current);
      setShareMenuOpen(false);
    } catch (err) { setLinkScanProgress(err.message || 'Could not open linked Note.'); }
  }
  async function scanCompleteLinks() {
    if (!vaultMode || !readerNote || linkScanBusy) return;
    stopLinkScan();
    const target = readerNote;
    const controller = new AbortController();
    linkScanRef.current = controller;
    setLinkScanBusy(true);
    setLinkScanProgress('Scanning linked Notes across your Vault…');
    try {
      const found = await scanAllVaultNoteLinks({
        reader: target,
        shouldStop: () => controller.signal.aborted,
        fetchPage: async (cursor) => responseJson(await sessionFetch(
          notesApi + '?paged=true&limit=25' +
          (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
          { cache: 'no-store', signal: controller.signal },
        )),
        onProgress: ({ scanned, total }) => {
          if (!controller.signal.aborted)
            setLinkScanProgress('Checked ' + scanned + ' of ' + total + ' Notes…');
        },
      });
      if (!found.cancelled && !controller.signal.aborted) {
        setLinkScan({ ...found, noteId: target.id });
        setLinkScanProgress('Checked all ' + found.total + ' Notes.');
      }
    } catch (err) {
      if (!controller.signal.aborted)
        setLinkScanProgress(err.message || 'Could not finish link scan. Try again.');
    } finally {
      if (linkScanRef.current === controller) {
        linkScanRef.current = null;
        setLinkScanBusy(false);
      }
    }
  }

  const active = subjects.find((subject) => subject.slug === activeSubject);
  const editorMetrics = noteBodyMetrics(answer);
  const currentGeminiDraft = geminiDraftSnapshot({ heading, answer, tagsText, activeSubject, editingId, newDraftId });
  function cancelGeminiReview() {
    geminiRequestRef.current?.abort();
    geminiRequestRef.current = null;
    setAiCleanupBusy(false);
    setGeminiSuggestion(null);
  }
  function applyGeminiSuggestion() {
    if (!geminiSuggestion || saving) return;
    if (!isGeminiSuggestionCurrent(geminiSuggestion.original, currentGeminiDraft)) {
      setGeminiSuggestion(null);
      setError('Your note changed after Gemini started. Run cleanup again to protect your new edits.');
      return;
    }
    setHeading(geminiSuggestion.suggested.heading);
    setAnswer(geminiSuggestion.suggested.answer);
    setTagsText(geminiSuggestion.suggested.tagsText);
    setPreview(false);
    setDraftStatus('Gemini suggestion applied to draft — press Save to keep your changes');
    setGeminiSuggestion(null);
  }
  const editorFeedback = noteEditorFeedback({
    vaultMode, hybridDrafts, saving, hybridReady, editingId,
    changed: Boolean(editorBaseline && (heading !== editorBaseline.heading ||
      answer !== editorBaseline.answer || tagsText !== editorBaseline.tags)),
    draftStatus, hybridError, error, message,
  });

  function openNewNote(subjectId = activeSubject) {
    if (!subjectId) {
      // The Notes editor requires a subject, but the action must remain
      // clickable and explain what is missing instead of silently disabling.
      createNoteAfterSubjectRef.current = true;
      setShowSubjectForm(true);
      setError('');
      setMessage('Create a subject below. Your new Note will open automatically.');
      return;
    }
    cancelGeminiReview();
    listReadEpoch.current++;
    const generation = ++hybridGenerationRef.current;
    setNewDraftId('');
    setHybridReady(!hybridDrafts || offlineReadOnly || !navigator.onLine);
    hybridRevisionRef.current = 0;
    const freshId = vaultMode ? crypto.randomUUID() : '';
    setNewDraftId(freshId);
    setHybridError('');
    hybridConflictRef.current = false;
    editorInitialRef.current = { heading: '', answer: '', tags: '' };
    setEditorBaseline({ heading: '', answer: '', tags: '' });
    editingNoteRef.current = null;
    setEditingId('');
    setHeading('');
    setAnswer('');
    setTagsText('');
    setError('');
    setMessage('');
    setPreview(false);
    setAnswerFullscreen(false);
    setDraftStatus('');
    setNoteDialog(true);
    if (hybridDrafts && !offlineReadOnly && navigator.onLine) void recoverNewHybridDraft(subjectId, generation);
    if (vaultMode && !hybridDrafts) {
      try {
        const localId = window.localStorage.getItem(newDraftPointerKey(subjectId));
        const local = JSON.parse(window.localStorage.getItem(hybridKey(localId)) || 'null')?.draft;
        if (localId && local?.subjectId === subjectId && local.baseSha === null) {
          setNewDraftId(localId);
          setHeading(local.heading || ''); setAnswer(local.answer || '');
          setTagsText((local.tags || []).join(', '));
          setDraftStatus('Recovered unsaved browser draft');
        }
      } catch { /* Browser drafts are optional. */ }
    }
  }

  function editNote(note) {
    cancelGeminiReview();
    listReadEpoch.current++;
    const generation = ++hybridGenerationRef.current;
    setHybridReady(!hybridDrafts || offlineReadOnly || !navigator.onLine);
    setHybridError('');
    hybridConflictRef.current = false;
    editorInitialRef.current = {
      heading: note.heading, answer: note.answer, tags: (note.tags || []).join(', '),
    };
    setEditorBaseline({
      heading: note.heading, answer: note.answer, tags: (note.tags || []).join(', '),
    });
    editingNoteRef.current = note;
    setEditingId(note.id);
    setHeading(note.heading);
    setAnswer(note.answer);
    setTagsText((note.tags || []).join(', '));
    setReaderNote(null);
    setError('');
    setMessage('');
    setPreview(false);
    setAnswerFullscreen(false);
    setDraftStatus('');
    setNoteDialog(true);
    if (hybridDrafts && !offlineReadOnly && navigator.onLine) void recoverHybridDraft(note, generation);
    if (vaultMode && !hybridDrafts) {
      try {
        const local = JSON.parse(window.localStorage.getItem(hybridKey(note.id)) || 'null')?.draft;
        if (local?.subjectId === note.subjectSlug && local.baseSha === note.sha) {
          setHeading(local.heading); setAnswer(local.answer);
          setTagsText((local.tags || []).join(', '));
          setDraftStatus('Recovered unsaved browser draft');
        }
      } catch { /* Keep GitHub content when recovery fails. */ }
    }
  }

  // Focus the title when the editor opens and when draft recovery finishes.
  // An editor in recovery has disabled inputs, so wait until it becomes ready.
  useEffect(() => {
    if (!noteDialog || (hybridDrafts && !hybridReady)) return undefined;
    const frame = window.requestAnimationFrame(() => headingRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [noteDialog, hybridDrafts, hybridReady]);

  const hasUnsavedEditorChanges = useCallback(() => {
    if (!vaultMode || !noteDialog || !editorInitialRef.current) return false;
    const baseline = editorInitialRef.current;
    return heading !== baseline.heading || answer !== baseline.answer ||
      tagsText !== baseline.tags;
  }, [vaultMode, noteDialog, heading, answer, tagsText]);

  function closeNoteEditor() {
    if (saving || (hybridDrafts && !hybridReady)) return;
    const changed = hasUnsavedEditorChanges();
    if (changed &&
        !window.confirm('Discard unsaved note edits? These changes will be lost.')) return;
    if (changed && vaultMode && !hybridDrafts) {
      try {
        window.localStorage.removeItem(hybridKey(editingId || newDraftId));
        if (!editingId &&
            window.localStorage.getItem(newDraftPointerKey(activeSubject)) === newDraftId)
          window.localStorage.removeItem(newDraftPointerKey(activeSubject));
      } catch { /* Discard still closes the editor when storage is blocked. */ }
    }
    cancelGeminiReview();
    hybridGenerationRef.current += 1;
    setNoteDialog(false);
    setPreview(false);
  }

  // Temporary draft writes are serialized. Browser storage is updated before
  // the request, so fast typing never creates parallel out-of-order revisions.
  useEffect(() => {
    if (!vaultMode || !hybridReady || !noteDialog || (!editingId && !newDraftId) ||
        !hasUnsavedEditorChanges()) return undefined;
    const current = notes.find((note) => note.id === editingId) ?? editingNoteRef.current;
    if (editingId && !current?.sha) return undefined;
    const noteId = editingId || newDraftId;
    const key = hybridKey(noteId);
    const draft = { subjectId: current?.subjectSlug || activeSubject, heading, answer,
      tags: [...new Set(tagsText.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 10),
      favorite: Boolean(current?.favorite), baseSha: current?.sha || null };
    try {
      const browserStorage = hybridDrafts ? window.sessionStorage : window.localStorage;
      browserStorage.setItem(key, JSON.stringify({ draft }));
      if (!editingId) browserStorage.setItem(newDraftPointerKey(activeSubject), noteId);
      if (!hybridDrafts) Promise.resolve().then(() => setDraftStatus('Draft saved in this browser'));
    } catch {
      Promise.resolve().then(() => setDraftStatus('Local autosave unavailable — copy your edits before closing'));
    }
    // The browser autosaves even if temporary Mongo draft preview is off.
    if (!hybridDrafts) return undefined;
    // Even while Save is running, preserve newer keystrokes in sessionStorage.
    if (saving) return undefined;
    // A conflicting edit is not a transient outage; keep the user's local
    // copy, but never overwrite the other device automatically.
    if (hybridConflictRef.current) return undefined;
    const generation = hybridGenerationRef.current;
    const timer = setTimeout(() => {
      if (generation !== hybridGenerationRef.current) return;
      if (!navigator.onLine) {
        setDraftStatus('Draft pending — offline');
        return;
      }
      setDraftStatus('Draft saving…');
      hybridPendingRef.current = hybridPendingRef.current.catch(() => {}).then(async () => {
        if (generation !== hybridGenerationRef.current) return;
        const revision = hybridRevisionRef.current + 1;
        const response = await responseJson(await fetch('/api/vault/drafts', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          cache: 'no-store', body: JSON.stringify({ id: noteId, revision, draft }),
        }));
        if (generation !== hybridGenerationRef.current) return;
        hybridRevisionRef.current = response.revision;
        setHybridError('');
        if (generation === hybridGenerationRef.current) {
          let stillLatest = false;
          try {
            stillLatest = window.sessionStorage.getItem(key) === JSON.stringify({ draft });
          } catch { /* A browser-disabled store cannot prove freshness. */ }
          setDraftStatus(stillLatest ? 'Draft saved' : 'Draft pending');
        }
      }).catch(async (err) => {
        if (generation !== hybridGenerationRef.current) return;
        // A lost response does not mean the MongoDB write failed. Read the
        // scoped draft back before declaring a conflict or retrying.
        try {
          const received = await responseJson(await fetch(
            '/api/vault/drafts?id=' + encodeURIComponent(noteId), { cache: 'no-store' },
          ));
          if (generation !== hybridGenerationRef.current) return;
          if (received.item && JSON.stringify(received.item.draft) === JSON.stringify(draft)) {
            hybridRevisionRef.current = received.item.revision;
            setHybridError('');
            const latest = window.sessionStorage.getItem(key) === JSON.stringify({ draft });
            setDraftStatus(latest ? 'Draft saved' : 'Draft pending');
            return;
          }
          if (received.item && received.item.revision >= hybridRevisionRef.current + 1)
            err = new Error('vault-draft-revision-conflict');
        } catch { /* Network failures remain pending; never overwrite remote. */ }
        if (generation !== hybridGenerationRef.current) return;
        if (err.message === 'vault-draft-revision-conflict') {
          hybridConflictRef.current = true;
          setHybridError('Draft conflict: another device changed this note. Your browser copy is preserved. Close and reopen the note to review both copies.');
        } else {
          setHybridError(err.message || 'Draft server unavailable. Retry when online.');
        }
        setDraftStatus('Draft pending');
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [hybridDrafts, hybridReady, noteDialog, editingId, newDraftId, activeSubject, heading, answer, tagsText,
    notes, saving, hybridError, hybridRetryToken, hasUnsavedEditorChanges]);

  function saveOffline({ allowWhileSaving = false } = {}) {
    if (!vaultMode || !activeSubject || (saving && !allowWhileSaving)) return false;
    if (!heading.trim() || !answer.trim()) {
      setError('Add a title and Note content before saving offline.');
      return false;
    }
    const current = notes.find((item) => item.id === editingId) ?? editingNoteRef.current;
    if (editingId && !current?.sha) {
      setError('Cannot queue this Note without its original saved version.');
      return false;
    }
    try {
      const tags = [...new Set(tagsText.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
      const offline = {
        id: editingId || newDraftId || crypto.randomUUID(),
        action: editingId ? 'update' : 'create',
        subjectId: current?.subjectSlug || activeSubject,
        baseSha: editingId ? current.sha : null,
        heading: heading.trim(), answer: answer.trim(), tags,
      };
      const key = vaultOfflineQueueKey(vaultOwnerId, vaultRepoId);
      enqueueVaultOfflineChange(window.localStorage, key, offline);
      window.dispatchEvent(new Event('oge:vault-offline-changed'));
      try {
        window.localStorage.removeItem(hybridKey(offline.id));
        if (!editingId && window.localStorage.getItem(newDraftPointerKey(activeSubject)) === offline.id)
          window.localStorage.removeItem(newDraftPointerKey(activeSubject));
      } catch { /* The queued localStorage copy is authoritative until GitHub sync. */ }
      setError('');
      setDraftStatus('Saved locally — review and sync when online');
      setMessage('Note saved to this browser. Review the pending offline edit before syncing online.');
      hybridGenerationRef.current += 1;
      setNoteDialog(false);
      setPreview(false);
      setAnswerFullscreen(false);
      return true;
    } catch (err) {
      setError(err.message || 'Browser storage is unavailable. Keep the editor open.');
      return false;
    }
  }

  function mergeSavedVaultNote(existing, note) {
    if (creationOrder && nextNotesCursor && !existing.some(item => item.id === note.id) &&
        existing.length && existing.every(item => compareNoteCreationDescending(note, item) > 0)) {
      // An older linked note belongs to a later page.
      return existing;
    }
    return mergeRecentVaultNotes(existing, [note]);
  }

  function showConfirmedNote(note) {
    const epoch = ++listReadEpoch.current;
    setNotes(current => vaultMode ? mergeSavedVaultNote(current, note) :
      [note, ...current.filter(item => item.id !== note.id)]);
    if (vaultMode) {
      try {
        const key = vaultReadCacheKey(vaultOwnerId, vaultRepoId);
        const saved = mergeRecentVaultNotes(notes, [note]);
        saveVaultReadCache(window.localStorage, key, subjects, saved);
        saveVaultReadCache(window.sessionStorage, key, subjects, saved);
      } catch { /* Keep showing the confirmed version if browser storage is full. */ }
    }
    expandedLibrary.current = false;
    setNextNotesCursor(null);
    void refreshLibrary(true, () => epoch === listReadEpoch.current, note).catch(() => {
      // A list refresh is independent of the confirmed save.
    });
  }

  async function saveNote(event) {
    event.preventDefault();
    if (vaultMode && (offlineReadOnly || !navigator.onLine)) { saveOffline(); return; }
    if (saving || !activeSubject || (hybridDrafts && !hybridReady)) return;
    listReadEpoch.current++;
    setSaving(true);
    const submittedEditor = JSON.stringify({
      heading, answer, tagsText, activeSubject, editingId, newDraftId,
    });
    if (hybridDrafts) await hybridPendingRef.current.catch(() => {});
    setError('');
    setMessage('');
    let attemptedGitHubSave = null;
    try {
      const tags = [...new Set(tagsText.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
      const current = notes.find((item) => item.id === editingId) ?? editingNoteRef.current;
      const payload = { subjectSlug: vaultMode && current ? current.subjectSlug : activeSubject,
        heading: heading.trim(), answer: answer.trim(), tags };
      const draftNoteId = editingId || newDraftId;
      if (hybridDrafts && draftNoteId && hasUnsavedEditorChanges()) {
        // Flush the exact editor snapshot before final GitHub Save. A 700 ms
        // debounce may otherwise leave the last characters only in the tab.
        // GitHub confirmation still decides whether the user sees Saved.
        const latest = { subjectId: current?.subjectSlug || activeSubject, heading, answer,
          tags, favorite: Boolean(current?.favorite), baseSha: current?.sha || null };
        const revision = hybridRevisionRef.current + 1;
        try {
          const temporary = await responseJson(await fetch('/api/vault/drafts', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
            body: JSON.stringify({ id: draftNoteId, revision, draft: latest }),
          }));
          hybridRevisionRef.current = temporary.revision;
          setDraftStatus('Draft saved');
        } catch {
          // Do not block final GitHub Save if the temporary-draft service is
          // down; preserve the local copy until the remote commit is verified.
          setDraftStatus('Draft pending');
        }
      }
      if (vaultMode && editingId && !current?.sha) throw new Error('saved version is missing. Refresh notes and try again.');
      // Only this submitted, immutable draft revision may be confirmed after a
      // lost Save response. Never use the potentially newer revision later.
      if (hybridDrafts && vaultMode && draftNoteId && hybridRevisionRef.current >= 1)
        attemptedGitHubSave = {
          noteId: draftNoteId, revision: hybridRevisionRef.current,
          submittedDraft: { subjectId: current?.subjectSlug || activeSubject,
            heading, answer, tags, favorite: Boolean(current?.favorite),
            baseSha: current?.sha || null },
        };
      const note = await responseJson(await sessionFetch(notesApi, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingId ? { ...payload, id: editingId,
          ...(vaultMode ? { sha: current.sha } : {}) } :
          (vaultMode ? { ...payload, id: newDraftId } : payload)),
      }));
      if (vaultMode) rememberSavedNote(note.id);
      // The submitted revision really was committed, but newer keystrokes
      // remain unsaved. Switch from "create this UUID" to "edit this UUID"
      // and advance the GitHub SHA so the NEXT Save is PUT, never a second
      // POST that conflicts with the already-created file.
      if (hybridDrafts && vaultMode &&
          JSON.stringify(liveEditorRef.current) !== submittedEditor) {
        const followup = stageVaultFollowupSave(notes, note, liveEditorRef.current);
        editingNoteRef.current = note;
        setNotes((existing) => mergeSavedVaultNote(existing, note));
        // A fast reload before the next 700 ms autosave still needs the
        // browser-only newer text, now tied to this committed GitHub SHA.
        // Never erase it if sessionStorage is disabled.
        try {
          window.sessionStorage.setItem(hybridKey(note.id),
            JSON.stringify({ draft: followup.pendingDraft }));
        } catch { /* Keep the active editor and retry draft autosave. */ }
        setEditingId(followup.editingId);
        setNewDraftId(followup.newDraftId);
        editorInitialRef.current = followup.baseline;
        setEditorBaseline(followup.baseline);
        // The submitted temporary MongoDB draft still looks like a new,
        // unfinished Note unless it is retired after GitHub confirmation.
        // Retire only THAT revision; never remove the newer browser text.
        const submittedRevision = hybridRevisionRef.current;
        const cleanup = await retireSubmittedVaultDraft({
          id: note.id, revision: submittedRevision, sha: note.sha,
          reconcile: async (body) => responseJson(await fetch('/api/vault/drafts', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            cache: 'no-store', body: JSON.stringify(body),
          })),
        });
        if (cleanup.cleared) {
          // A later autosave starts a new draft revision with this Note's
          // newly committed GitHub SHA as its base, not the old create SHA.
          hybridRevisionRef.current = 0;
          if (!editingId) {
            try {
              if (window.sessionStorage.getItem(newDraftPointerKey(activeSubject)) === draftNoteId)
                window.sessionStorage.removeItem(newDraftPointerKey(activeSubject));
            } catch { /* A blocked browser store must not block saving. */ }
          }
        }
        // The editor's visible heading/body/tags are deliberately untouched.
        // On the next autosave the draft's baseSha corresponds to this
        // confirmed GitHub Note rather than the old create intent.
        setDraftStatus(cleanup.cleared
          ? 'Newer edits pending — earlier revision saved'
          : 'Note saved — previous draft cleanup pending; newer edits retained');
        setMessage(cleanup.cleared
          ? 'The earlier version was saved. Your newer text is still here; press Save again to update the same Note.'
          : 'The earlier version was saved. Your newer text is intact; draft cleanup could not be confirmed.');
        return;
      }
      if (hybridDrafts && draftNoteId) {
        // Normal Save and recovered Save share the same GitHub-verified,
        // transactional, revision-CAS draft cleanup and metadata receipt.
        // A GitHub-confirmed note is NOT permission to discard an uncertain
        // or newer temporary draft.
        let cleaned;
        try {
          cleaned = await responseJson(await fetch('/api/vault/drafts', {
            method: 'DELETE', headers: { 'Content-Type': 'application/json' },
            cache: 'no-store', body: JSON.stringify({
              id: draftNoteId, revision: hybridRevisionRef.current, sha: note.sha,
            }),
          }));
        } catch {
          // DELETE might have committed its MongoDB transaction even if its
          // HTTP acknowledgment was lost. Retry only the confirmed-cleanup
          // coordinator, NOT the GitHub note Save.
          try {
            cleaned = await responseJson(await fetch('/api/vault/drafts', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              cache: 'no-store', body: JSON.stringify({
                id: draftNoteId, revision: hybridRevisionRef.current, sha: note.sha,
              }),
            }));
          } catch {
            setDraftStatus('Note saved — draft cleanup pending');
            setMessage('This version was saved. Draft cleanup could not be confirmed. Your editor remains open so you can review it.');
            return;
          }
        }
        if (cleaned?.confirmed !== true || cleaned.cleared !== true) {
          setDraftStatus('Note saved — newer draft retained');
          setMessage('Your submitted version was saved, but a temporary draft remains. Review it before closing.');
          return;
        }
        // Do not clear a browser recovery copy that differs from the
        // submitted version, even if the server CAS cleanup succeeded.
        const draftKeyName = hybridKey(draftNoteId);
        const confirmedDraft = {
          subjectId: current?.subjectSlug || activeSubject, heading, answer,
          tags, favorite: Boolean(current?.favorite), baseSha: current?.sha || null,
        };
        let safeLocalCopy = true;
        let hasLocalCopy = false;
        try {
          const raw = window.sessionStorage.getItem(draftKeyName);
          if (raw) {
            hasLocalCopy = true;
            const local = JSON.parse(raw)?.draft;
            safeLocalCopy = Boolean(local) &&
              JSON.stringify(local) === JSON.stringify(confirmedDraft);
          }
        } catch { safeLocalCopy = false; }
        if (!safeLocalCopy ||
            JSON.stringify(liveEditorRef.current) !== submittedEditor) {
          setDraftStatus('Note saved — newer browser draft retained');
          setMessage('Your submitted version was saved. The browser draft differs; review it before closing.');
          return;
        }
        if (hasLocalCopy) window.sessionStorage.removeItem(draftKeyName);
        if (!editingId &&
            window.sessionStorage.getItem(newDraftPointerKey(activeSubject)) === draftNoteId)
          window.sessionStorage.removeItem(newDraftPointerKey(activeSubject));
      }
      // An edit that raced with confirmed cleanup must remain in the open
      // editor. Never close over new text just because an older Save worked.
      if (hybridDrafts && JSON.stringify(liveEditorRef.current) !== submittedEditor) {
        setDraftStatus('Newer edits pending — earlier revision saved');
        setMessage('Your submitted version was saved. New edits remain in the editor.');
        return;
      }
      if (vaultMode && !hybridDrafts) {
        if (JSON.stringify(liveEditorRef.current) !== submittedEditor) {
          // Persist the newer typed text with the fresh GitHub SHA before
          // switching from POST to PUT. A reload must not recreate the Note.
          try {
            const newer = liveEditorRef.current;
            window.localStorage.setItem(hybridKey(note.id), JSON.stringify({
              draft: {
                subjectId: note.subjectSlug, heading: newer.heading, answer: newer.answer,
                tags: [...new Set(newer.tagsText.split(',').map((tag) =>
                  tag.trim().toLowerCase()).filter(Boolean))].slice(0, 10),
                baseSha: note.sha,
              },
            }));
            if (!editingId && window.localStorage.getItem(newDraftPointerKey(activeSubject)) === newDraftId)
              window.localStorage.removeItem(newDraftPointerKey(activeSubject));
          } catch { /* Keep text in the live editor if storage is unavailable. */ }
          editingNoteRef.current = note;
          setNotes((existing) => mergeSavedVaultNote(existing, note));
          setEditingId(note.id);
          setNewDraftId('');
          const baseline = { heading: note.heading, answer: note.answer,
            tags: (note.tags || []).join(', ') };
          editorInitialRef.current = baseline;
          setEditorBaseline(baseline);
          setDraftStatus('Newer edits pending — earlier version saved');
          setMessage('The earlier version was saved. Your newer edits are still here.');
          return;
        }
        try {
          const raw = window.localStorage.getItem(hybridKey(note.id));
          if (raw) {
            const copy = JSON.parse(raw)?.draft;
            if (copy?.heading === heading && copy?.answer === answer)
              window.localStorage.removeItem(hybridKey(note.id));
          }
          if (!editingId && window.localStorage.getItem(newDraftPointerKey(activeSubject)) === newDraftId)
            window.localStorage.removeItem(newDraftPointerKey(activeSubject));
        } catch { /* Browser storage must not block a confirmed GitHub Save. */ }
      }
      if (!vaultMode && JSON.stringify(liveEditorRef.current) !== submittedEditor) {
        setNotes(current => [note, ...current.filter(item => item.id !== note.id)]);
        setEditingId(note.id);
        const baseline = { heading: note.heading, answer: note.answer, tags: note.tags.join(', ') };
        editorInitialRef.current = baseline;
        setEditorBaseline(baseline);
        setMessage('Your earlier version was saved. Your newer edits are still here.');
        return;
      }
      hybridGenerationRef.current += 1;
      setNewDraftId('');
      editorInitialRef.current = null;
      setEditorBaseline(null);
      setNoteDialog(false);
      setAnswerFullscreen(false);
      setPreview(false);
      setEditingId(note.id);
      setMessage('Note saved successfully.');
      showConfirmedNote(note);
    } catch (err) {
      // A network failure can arrive after GitHub committed. Queue the same
      // stable ID and review its remote revision after reconnecting, never
      // retry an uncertain POST blindly.
      if (vaultMode && (!navigator.onLine || err instanceof TypeError) &&
          saveOffline({ allowWhileSaving: true })) return;
      if (attemptedGitHubSave && hybridDrafts && vaultMode) {
        // An HTTP error does NOT prove GitHub rejected the commit. Verify
        // immutable GitHub content, then independently CAS-clear ONLY that
        // saved draft revision. Neither operation issues a second Git commit.
        try {
          const checked = await responseJson(await fetch(
            '/api/vault/drafts?id=' + encodeURIComponent(attemptedGitHubSave.noteId) +
            '&confirm=true&revision=' + attemptedGitHubSave.revision,
            { cache: 'no-store' },
          ));
          if (checked.confirmed === true) {
            let reconciled = null;
            try {
              reconciled = await responseJson(await fetch('/api/vault/drafts', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                cache: 'no-store',
                body: JSON.stringify({
                  id: attemptedGitHubSave.noteId,
                  revision: attemptedGitHubSave.revision, sha: checked.sha,
                }),
              }));
            } catch { /* A second network failure must retain every draft. */ }
            if (reconciled?.confirmed && reconciled.cleared) {
              if (vaultMode && reconciled.note?.id) rememberSavedNote(reconciled.note.id);
              let safeLocalCopy = true;
              try {
                const key = hybridKey(attemptedGitHubSave.noteId);
                const raw = window.sessionStorage.getItem(key);
                if (raw) {
                  const browser = JSON.parse(raw)?.draft;
                  safeLocalCopy = JSON.stringify(browser) ===
                    JSON.stringify(attemptedGitHubSave.submittedDraft);
                  if (safeLocalCopy &&
                      JSON.stringify(liveEditorRef.current) === submittedEditor) {
                    window.sessionStorage.removeItem(key);
                    if (!editingId && window.sessionStorage.getItem(
                      newDraftPointerKey(activeSubject)) === attemptedGitHubSave.noteId)
                      window.sessionStorage.removeItem(newDraftPointerKey(activeSubject));
                  }
                }
              } catch { safeLocalCopy = false; }
              if (safeLocalCopy &&
                  JSON.stringify(liveEditorRef.current) === submittedEditor) {
                hybridGenerationRef.current += 1;
                setNewDraftId('');
                editorInitialRef.current = null;
                setEditorBaseline(null);
                setNoteDialog(false);
                setAnswerFullscreen(false);
                setPreview(false);
                setEditingId(reconciled.note.id);
                setMessage('Note saved successfully.');
                showConfirmedNote({ ...reconciled.note, subjectSlug: reconciled.note.subjectSlug || reconciled.note.subjectId });
                return;
              }
            }
            // A saved revision is not proof that a newer concurrent draft was
            // saved. Leave the editor and local recovery copy available.
            setDraftStatus('Save confirmed — newer or unchecked draft retained');
            setMessage('Your submitted version was saved. Another draft may remain; close and reopen to review it before saving again.');
            return;
          }
        } catch { /* GitHub/offline failures never become a Saved state. */ }
        setDraftStatus('Draft pending — save confirmation needed');
      }
      setError(vaultMode ? vaultSaveFailureMessage(err) : (err.message || 'Could not save this Note.'));
      if (vaultMode) setDraftStatus('Save not confirmed — keep your draft');
    } finally {
      setSaving(false);
    }
  }


  async function cleanupWithGemini() {
    if (aiCleanupBusy || saving || (hybridDrafts && !hybridReady)) return;
    if (!heading.trim() || !answer.trim()) {
      setError('Add a heading and note content before using Gemini.');
      return;
    }
    const original = geminiDraftSnapshot({
      heading, answer, tagsText, activeSubject, editingId, newDraftId,
    });
    const controller = new AbortController();
    geminiRequestRef.current?.abort();
    geminiRequestRef.current = controller;
    setAiCleanupBusy(true);
    setGeminiSuggestion(null);
    setError('');
    setMessage('');
    try {
      const result = await responseJson(await fetch('/api/notes/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          heading: heading.trim(),
          answer: answer.trim(),
          tags: tagsText.split(',').map((tag) => tag.trim()).filter(Boolean),
        }),
      }));
      if (controller.signal.aborted) return;
      if (!isGeminiSuggestionCurrent(original, liveEditorRef.current)) {
        setError('Your note changed while Gemini was working. Run cleanup again to protect your newer edits.');
        return;
      }
      setGeminiSuggestion({
        original,
        suggested: {
          heading: result.heading,
          answer: result.answer,
          tagsText: (result.tags || []).join(', '),
        },
      });
      setDraftStatus('Gemini suggestion ready — compare before applying');
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err.message || 'Gemini could not clean up this note.');
    } finally {
      if (geminiRequestRef.current === controller) {
        geminiRequestRef.current = null;
        setAiCleanupBusy(false);
      }
    }
  }

  async function toggleFavorite(note) {
    if (offlineReadOnly || !navigator.onLine) { setError('Reconnect before changing favorites.'); return; }
    listReadEpoch.current++;
    listWrites.current++;
    setError('');
    try {
      await responseJson(await sessionFetch(notesApi, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: note.id, favorite: !note.favorite,
          ...(vaultMode ? { sha: note.sha } : {}) }),
      }));
      await load(activeSubject);
    } catch (err) {
      setError(err.message || 'Could not update favorite.');
    } finally { listWrites.current--; }
  }

  async function togglePinned(note) {
    if (offlineReadOnly || !navigator.onLine) {
      setError('Reconnect before changing pinned Notes.');
      return;
    }
    listReadEpoch.current++;
    listWrites.current++;
    setError('');
    try {
      await responseJson(await sessionFetch(notesApi, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: note.id, pinned: !note.pinned,
          ...(vaultMode ? { sha: note.sha } : {}) }),
      }));
      await load(activeSubject);
    } catch (err) { setError(err.message || 'Could not update pin.'); } finally { listWrites.current--; }
  }

  async function deleteNote(note) {
    if (offlineReadOnly || !navigator.onLine) { setError('Reconnect before deleting Notes.'); return; }
    if (!window.confirm(`Delete “${note.heading}” permanently? This cannot be undone.`)) return;
    listReadEpoch.current++;
    listWrites.current++;
    setError('');
    try {
      await responseJson(await fetch(notesApi + '?id=' + encodeURIComponent(note.id) +
        (vaultMode ? '&sha=' + encodeURIComponent(note.sha || '') : ''), { method: 'DELETE' }));
      invalidateSessionCache(notesApi);
      setReaderNote(null);
      setNoteDialog(false);
      setMessage('Note deleted.');
      await load(activeSubject);
    } catch (err) {
      setError(err.message || 'Could not delete this note.');
    } finally { listWrites.current--; }
  }

  useEffect(() => {
    if (!showSubjectForm) return undefined;
    const frame = window.requestAnimationFrame(() => subjectInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [showSubjectForm]);

  async function createSubject(event) {
    if (offlineReadOnly) { event.preventDefault(); setError('Reconnect before creating subjects.'); return; }
    event.preventDefault();
    if (subjectSaving) return;
    listReadEpoch.current++;
    setSubjectSaving(true);
    setError('');
    try {
      const subject = await responseJson(await sessionFetch('/api/subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: subjectName }),
      }));
      setSubjectName('');
      setShowSubjectForm(false);
      await load(subject.slug);
      if (createNoteAfterSubjectRef.current) {
        createNoteAfterSubjectRef.current = false;
        openNewNote(subject.slug);
      } else {
        setMessage('Subject created.');
      }
    } catch (err) {
      setError(err.message || 'Could not create the subject.');
    } finally {
      setSubjectSaving(false);
    }
  }

  async function shareReaderNote() {
    if (!readerNote) return;
    const subject = subjects.find((item) => item.slug === readerNote.subjectSlug) || active;
    const text = `${readerNote.heading || 'Untitled note'}\n\n${readerNote.answer || ''}\n\n${subject?.name || 'OgeNotes'} · OgeNotes`;
    try {
      if (navigator.share) {
        await navigator.share({ title: readerNote.heading || 'OgeNotes note', text });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setMessage('Note text copied. Paste it into WhatsApp or another app.');
      } else {
        window.prompt('Copy your note text:', text);
      }
    } catch (err) {
      if (err?.name !== 'AbortError') setError('Sharing failed. You can try Print / Save PDF instead.');
    }
    setShareMenuOpen(false);
  }

  async function saveReaderPdfToFiles() {
    if (!readerNote || !vaultMode || savingReaderPdf) return;
    setSavingReaderPdf(true);
    setShareMenuOpen(false);
    try {
      if (!navigator.onLine) throw new Error('Connect to save a PDF to My Files.');
      const subject = subjects.find((item) => item.slug === readerNote.subjectSlug);
      const pdf = await notePdfFile(readerNote, subject?.name || 'Notes');
      await saveNotePdfToVault(pdf);
      window.alert('PDF saved to My Files. Open My Files to preview or download it.');
    } catch (err) {
      window.alert(err.message || 'PDF save failed. Try Print / Save PDF instead.');
    } finally { setSavingReaderPdf(false); }
  }

  function printReaderNote() {
    if (!readerNote) return;
    setShareMenuOpen(false);
    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      setError('Allow pop-ups to print or save this note as a PDF.');
      return;
    }
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
    const subject = subjects.find((item) => item.slug === readerNote.subjectSlug) || active;
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(readerNote.heading || 'OgeNotes note')}</title><style>
      @page{margin:16mm}body{font:11pt/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#17231b;max-width:850px;margin:32px auto;padding:0 20px;overflow-wrap:anywhere}
      header{border-bottom:1px solid #d8e0da;padding-bottom:18px;margin-bottom:24px}small{color:#66736a;text-transform:uppercase;letter-spacing:.08em}h1{font-size:26pt;line-height:1.2;margin:10px 0}p{margin:0 0 14px}pre{white-space:pre-wrap;background:#f3f5f3;padding:12px;border-radius:6px}code{font-family:ui-monospace,SFMono-Regular,monospace;background:#f0f3f0;padding:2px 4px}blockquote{border-left:3px solid #71947a;margin-left:0;padding-left:14px;color:#46564a}a{color:#2f6b42}
      @media print{body{margin:0;padding:0}.print-help{display:none}}
      </style></head><body><header><small>${escapeHtml(subject?.name || 'YOUR LIBRARY')} · OGENOTES</small><h1>${escapeHtml(readerNote.heading || 'Untitled note')}</h1></header><main>${vaultMode ? cameraBlocks(readerNote.answer).map(block => block.kind === 'text' ? markdownHtml(block.text) : block.slot.fileId ? '<figure><img style="max-width:100%;max-height:85vh;object-fit:contain" src="' + escapeHtml(new URL(attachmentImageUrl(block.slot.fileId), window.location.origin).href) + '" alt="' + escapeHtml(block.slot.caption || 'Note attachment') + '"><figcaption>' + escapeHtml(block.slot.caption) + '</figcaption></figure>' : '<p>[Image pending] ' + escapeHtml(block.slot.caption) + '</p>').join('') : markdownHtml(readerNote.answer || '')}</main><p class="print-help">Use your browser’s Print command to print or save this note as a PDF.</p><script>window.onload=()=>window.print()<\/script></body></html>`);
    printWindow.document.close();
  }

  function insertFormatting(format) {
    if (hybridDrafts && saving) return;
    const field = answerRef.current;
    if (!field) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const selected = answer.slice(start, end);
    let before = '';
    let value = selected || 'text';
    let after = '';
    if (format === 'bold') { before = '**'; after = '**'; }
    if (format === 'code') { before = '`'; after = '`'; }
    if (format === 'codeblock') { before = '```bash\n'; after = '\n```'; value = selected || 'command'; }
    if (format === 'list') {
      const lineStart = answer.lastIndexOf('\n', start - 1) + 1;
      const lineEnd = answer.indexOf('\n', end);
      const actualEnd = lineEnd < 0 ? answer.length : lineEnd;
      const list = answer.slice(lineStart, actualEnd).split('\n').map((line) => `- ${line}`).join('\n');
      setAnswer(`${answer.slice(0, lineStart)}${list}${answer.slice(actualEnd)}`);
      return;
    }
    setAnswer(`${answer.slice(0, start)}${before}${value}${after}${answer.slice(end)}`);
  }

  useEffect(() => {
    if (!noteDialog) return undefined;
    const saveShortcut = (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.key !== 'Enter' ||
          event.repeat || saving || (hybridDrafts && !hybridReady)) return;
      event.preventDefault();
      document.getElementById('noteForm')?.requestSubmit();
    };
    window.addEventListener('keydown', saveShortcut);
    return () => window.removeEventListener('keydown', saveShortcut);
  }, [noteDialog, saving, hybridDrafts, hybridReady]);

  useEffect(() => {
    if (!vaultMode || !noteDialog || !hasUnsavedEditorChanges()) return undefined;
    const guard = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [vaultMode, noteDialog, hasUnsavedEditorChanges]);

  useEffect(() => {
    if (!noteDialog && !readerNote) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        if (!readerNote || noteDialog || event.defaultPrevented || event.repeat ||
            event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        // Do not steal arrows from an editor, search field or other text control.
        if (event.target instanceof Element &&
            event.target.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return;
        const step = event.key === 'ArrowRight' ? 1 : -1;
        const next = readerSequence[readerIndex + step];
        if (!next) return;
        event.preventDefault();
        linkScanRef.current?.abort();
        linkScanRef.current = null;
        setLinkScanBusy(false);
        setReaderNote(next);
        setShareMenuOpen(false);
        return;
      }
      if (event.key !== 'Escape') return;
      if (answerFullscreen) { setAnswerFullscreen(false); return; }
      if (noteDialog && !saving && (!hybridDrafts || hybridReady)) {
        closeNoteEditor();
        return;
      }
      linkScanRef.current?.abort();
      linkScanRef.current = null;
      setLinkScanBusy(false);
      setReaderNote(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [noteDialog, readerNote, readerSequence, readerIndex, answerFullscreen, saving, hybridDrafts, hybridReady, hasUnsavedEditorChanges]);

  return (
    <main className="shell">
      <ActionLoading active={saving || subjectSaving || savingReaderPdf || aiCleanupBusy || loadingMoreNotes || searchScanBusy || linkScanBusy} label={saving ? 'Saving note…' : subjectSaving ? 'Saving subject…' : savingReaderPdf ? 'Preparing PDF…' : aiCleanupBusy ? 'Cleaning up note…' : 'Loading notes…'} />
      <SiteNavbar notesHref={vaultMode ? '/vault/notes' : '/notes'} showFiles={vaultMode} actions={<ThemeToggle />} />
      {vaultMode && <VaultOfflineQueue ownerId={vaultOwnerId} repoId={vaultRepoId}
        notesApi={notesApi} onSynced={() => { invalidateSessionCache(notesApi); return load(activeSubject); }} />}

      <nav className="subject-nav" aria-label="Subjects">
        {subjects.map((subject) => (
          <span className="subject-item" key={subject.slug}>
            <button
              type="button"
              className={subject.slug === activeSubject ? 'subject-tab active' : 'subject-tab'}
              onClick={() => {
                const url = new URL(window.location.href);
                url.searchParams.delete('note');
                url.searchParams.set('subject', subject.slug);
                window.history.replaceState(window.history.state, '', url);
                setActiveSubject(subject.slug);
                setPagination({ scope: '', index: 0, order: [] });
                setGlobalSearch(false);
                setQuery('');
                setSelectedTag('');
                setError('');
                if (scopedCreationOrder && navigator.onLine && (loading || subject.slug !== loadedSubject)) {
                  void load(subject.slug, true);
                }
              }}
              aria-pressed={subject.slug === activeSubject}
            >
              {subject.name}
            </button>
          </span>
        ))}
        <button type="button" className="subject-add" disabled={offlineReadOnly} onClick={() => {
          if (showSubjectForm) createNoteAfterSubjectRef.current = false;
          setShowSubjectForm((value) => !value);
        }} aria-expanded={showSubjectForm}>＋ Add subject</button>
      </nav>

      {showSubjectForm && (
        <form className="subject-create-form" onSubmit={createSubject}>
          <input ref={subjectInputRef} value={subjectName} onChange={(event) => setSubjectName(event.target.value)} placeholder="New subject name" maxLength={60} required aria-label="New subject name" />
          <button className="add-button" type="submit" disabled={subjectSaving}>{subjectSaving ? 'Adding…' : 'Add subject'}</button>
          <button className="text-button" type="button" onClick={() => {
            setShowSubjectForm(false);
            createNoteAfterSubjectRef.current = false;
          }}>Cancel</button>
        </form>
      )}

      <section className="intro">
        <div>
          <p className="eyebrow">YOUR PERSONAL KNOWLEDGE BASE</p>
          <h1>{globalSearch ? 'Your library' : (active?.name || 'Your')} notes<span className="period">.</span></h1>
          <p className="subtitle">A clear place for the commands, concepts, and things you learn.</p>
        </div>
        <div className="intro-actions">
          <button className="add-button" type="button" onClick={() => openNewNote()}><span>＋</span> Add a note</button>
          {vaultMode && vaultTools.length > 0 && (
            <details className="notes-tools note-share-wrap">
              <summary className="note-share-button">Notes tools</summary>
              <nav className="note-share-menu" aria-label="Notes tools">
                {vaultTools.map(({ href, label }) => <Link key={href} href={href}>{label}</Link>)}
              </nav>
            </details>
          )}
        </div>
      </section>

      <section className="stats" aria-label="Note statistics">
        <div className="stat"><span className="stat-number">{String(vaultMode ? (vaultLibraryTotal ?? notes.length) : notes.length).padStart(2, '0')}</span><span className="stat-label">TOTAL NOTES</span></div>
        <div className="stat-divider" />
        <div className="stat"><span className="stat-number">{String(subjects.length).padStart(2, '0')}</span><span className="stat-label">SUBJECTS</span></div>
        <div className="stat-spacer" />
        <div className="search-wrap"><span aria-hidden="true">⌕</span><input type="search" placeholder={globalSearch ? 'Search all subjects…' : 'Search this subject…'} aria-label="Search notes" value={query} onChange={(event) => setQuery(event.target.value)} />{query && <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Clear search">×</button>}</div>
        <button type="button" className={globalSearch ? 'global-search-toggle active' : 'global-search-toggle'} aria-pressed={globalSearch} onClick={() => { setGlobalSearch((value) => !value); setQuery(''); setSelectedTag(''); }}>⌕ {globalSearch ? 'All subjects' : 'Search all subjects'}</button>
      </section>

      {!globalSearch && activeSubject && <SubjectLearningPlaylists subjectSlug={activeSubject} vaultMode={vaultMode} selectedTrack={currentPlaylistFilter} onSelect={setPlaylistFilter} />}

      <section className="notes-section">
        {!globalSearch && currentPlaylistFilter && <p role="status">Showing saved Notes associated with this playlist.{vaultMode && nextNotesCursor ? ' Load more Notes to see older results.' : ''} Older captures may need to be saved again to register their association.</p>}
        <div className="section-heading">
          <div><p className="eyebrow">THE LIBRARY</p><h2>{globalSearch ? 'Search results' : currentPlaylistFilter ? currentPlaylistFilter.title + ' notes' : 'All notes'} <span className="count-pill">{visibleNotes.length}</span></h2></div>
          <label className="sort-control">Sort <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} aria-label="Sort notes">{vaultMode && <option value="created-desc">Newest created</option>}<option value="latest">Latest updated</option><option value="oldest">Oldest first</option><option value="title-asc">Title A–Z</option><option value="title-desc">Title Z–A</option></select></label>
        </div>
        <div className="note-filters" aria-label="Note filters">
          <button type="button" className={favoritesOnly ? 'filter-chip active' : 'filter-chip'} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((value) => !value)}>★ Favorites</button>
          <button type="button" className={pinnedOnly ? 'filter-chip active' : 'filter-chip'} aria-pressed={pinnedOnly} onClick={() => setPinnedOnly((value) => !value)}>📌 Pinned</button>
          {availableTags.length > 0 && <label className="tag-filter">Tag <select value={selectedTag} onChange={(event) => setSelectedTag(event.target.value)} aria-label="Filter notes by tag"><option value="">All tags</option>{availableTags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}</select></label>}
          {(query || globalSearch || favoritesOnly || pinnedOnly || selectedTag || currentPlaylistFilter) && <button type="button" className="clear-filters" onClick={() => { setQuery(''); setGlobalSearch(false); setFavoritesOnly(false); setPinnedOnly(false); setSelectedTag(''); setPlaylistFilter(null); }}>Clear all</button>}
        </div>

        {vaultMode && query.trim() && nextNotesCursor && <div className="oge-vault-notes-pagination" role="group" aria-label="Search all Notes">
          <p role="status">Searching {notes.length} of {totalVaultNotes ?? notes.length} loaded Notes. Older notes may be on other pages.</p>
          <button type="button" className="add-button" onClick={() => void scanRemainingVaultNotes()}
            disabled={searchScanBusy || loadingMoreNotes || loading || saving || noteDialog}>
            {searchScanBusy ? 'Searching…' : 'Search all notes'}
          </button>
          {searchScanBusy && <button type="button" className="text-button"
            onClick={() => searchScanRef.current?.abort()}>Stop search</button>}
        </div>}
        {vaultMode && searchScanStatus && <p role="status">{searchScanStatus}</p>}
        {error && !noteDialog && <p className="page-error" role="alert">{error}</p>}
        {message && !noteDialog && <p className="form-success" role="status">{message}</p>}
        {loading ? <LoadingScreen label="Loading your notes…"/>
          : pageNotes.length ? <div className="notes-grid">{pageNotes.map((note, index) => (
            <article className="note-card" key={note.id}>
              <button type="button" className="card-open" onClick={() => { listReadEpoch.current++; setReaderNote(note); }} aria-label={`Open note: ${note.heading}`}>
                <span className="card-top"><span className="note-index">NO. {String(pageOffset + index + 1).padStart(2, '0')}</span><span className="note-badges">{note.pinned && <span title="Pinned">📌</span>}{note.favorite && <span title="Favorite">★</span>}</span></span>
                <span className="note-title">{note.heading}</span>
                <span className="note-preview">{note.answer}</span>
                {vaultMode && pendingCameraCount(note.answer) > 0 && <span className="oge-camera-pending">{pendingCameraCount(note.answer)} image(s) pending</span>}
                <span className="card-tags">{(note.tags || []).map((tag) => <span key={tag} className="tag-chip">{tag}</span>)}</span>
                <span className="card-bottom" title={creationOrder ? 'Created' : 'Last saved'}>◷ <span>{savedLabel(creationOrder ? note.createdAt : note.updatedAt || note.createdAt)}</span></span>
              </button>
              <div className="note-card-actions" aria-label={`Actions for ${note.heading}`}>
                <button type="button" className={note.favorite ? 'metadata-action selected' : 'metadata-action'} onClick={() => toggleFavorite(note)} aria-pressed={Boolean(note.favorite)} aria-label={note.favorite ? 'Remove favorite' : 'Add favorite'} title={note.favorite ? 'Remove favorite' : 'Add favorite'}>★</button>
                <button type="button" className={note.pinned ? 'metadata-action selected' : 'metadata-action'}
                  onClick={() => togglePinned(note)} aria-pressed={Boolean(note.pinned)}
                  aria-label={note.pinned ? 'Unpin note: ' + note.heading : 'Pin note: ' + note.heading}
                  title={note.pinned ? 'Unpin' : 'Pin'}>⌖</button>
                <button type="button" className="edit-note" onClick={() => editNote(note)} aria-label={`Edit note: ${note.heading}`} title="Edit note">✎</button>
                <button type="button" className="delete-note" onClick={() => deleteNote(note)} aria-label={`Delete note: ${note.heading}`} title="Delete note">×</button>
              </div>
            </article>
          ))}</div> : <div className="empty-state"><span className="empty-icon">⌕</span><h3>{query ? (vaultMode && nextNotesCursor ? 'No matches in loaded notes yet' : 'No notes found')
              : vaultMode && nextNotesCursor && !globalSearch && !favoritesOnly && !selectedTag
                ? 'No Notes from this subject loaded yet' : 'Start your collection'}</h3>
              <p>{query ? (vaultMode && nextNotesCursor
                ? 'Use Search all notes above to check older pages.'
                : 'Try another search, or clear the filters.')
                : vaultMode && nextNotesCursor && !globalSearch && !favoritesOnly && !selectedTag
                  ? 'More notes may be available. Load them to find notes in this subject.'
                  : !activeSubject
                    ? 'Create a subject first; it helps organize your notes. Add a note will guide you through setup.'
                    : 'Add a note to this subject, then come back to study it.'}</p>
              {vaultMode && nextNotesCursor && !query.trim() && !globalSearch &&
                !favoritesOnly && !selectedTag && activeSubject && <button
                  className="add-button" type="button"
                  onClick={() => void scanRemainingVaultNotes({ subjectOnly: true })}
                  disabled={searchScanBusy || loadingMoreNotes || saving || noteDialog}>
                  {searchScanBusy ? 'Finding…' : 'Find older Notes in this subject'}
                </button>}
              <button className="add-button" type="button" onClick={() => openNewNote()}>
                <span>＋</span> {activeSubject ? 'Add a note' : 'Create a subject to add notes'}
              </button></div>}
        {!loading && (pageCount > 1 || (canScanNext && pageNotes.length > 0)) && (
          <nav className="pagination" aria-label="Notes pages">
            <p className="pagination-summary">
              {pageOffset + 1}–{pageOffset + pageNotes.length} of {orderedNotes.length}
              {canScanNext ? ' loaded' : ''} notes
            </p>
            <div className="pagination-actions">
              <button type="button" disabled={pageIndex === 0 || pageBusy}
                onClick={() => setPagination({ ...libraryPage, index: pageIndex - 1 })}>Previous</button>
              <span aria-live="polite">Page {pageIndex + 1}{!canScanNext && ` of ${pageCount}`}</span>
              <button type="button"
                disabled={pageBusy || (pageIndex + 1 >= pageCount && !canScanNext)}
                onClick={() => void nextLibraryPage()}>Next</button>
            </div>
          </nav>
        )}
        {!loading && canScanNext && !pageNotes.length && (
          <div className="pagination">
            <p className="pagination-summary">{notes.length} of {totalVaultNotes ?? notes.length} notes loaded</p>
            <div className="pagination-actions">
              <button type="button" onClick={() => void loadMoreVaultNotes()} disabled={pageBusy}>
                {loadingMoreNotes ? 'Loading…' : 'Load more notes'}
              </button>
            </div>
          </div>
        )}
      </section>

      <footer><span>Built for learning, one note at a time.</span><span>PRIVATE · SUBJECT BASED</span></footer>

      {noteDialog && <div className="modal-backdrop editor-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeNoteEditor(); }}>
        <section className="dialog editor-dialog" role="dialog" aria-modal="true" aria-labelledby="formTitle">
          <button className="close-button" type="button" onClick={closeNoteEditor} aria-label="Close form">×</button>
          <p className="eyebrow">{editingId ? 'EDIT NOTE' : 'GROW YOUR LIBRARY'}</p>
          <h2 id="formTitle">{editingId ? 'Edit note' : 'Add a note'}<span className="period">.</span></h2>
          <p className="form-subtitle">{editingId ? 'Update the heading, tags, or answer.' : 'Give it a clear heading and capture what you learned.'}</p>
          <form id="noteForm" onSubmit={saveNote}>
            {vaultMode && <p className="field-hint">Type {'<camera/>'} to add a photo later, or put {'<image src="https://example.com/photo.jpg"/>'} on its own line to show a linked image.</p>}
            <label htmlFor="heading">HEADING</label>
            <input ref={headingRef} id="heading" maxLength={160} placeholder="Enter a note title" value={heading} onChange={(event) => { setHeading(event.target.value); setDraftStatus('Unsaved changes'); }} disabled={hybridDrafts && (!hybridReady || saving)} required />
            <label htmlFor="noteTags">TAGS <span className="field-hint">comma-separated · up to 10</span></label>
            <input id="noteTags" maxLength={260} placeholder="e.g. reference, review, important" value={tagsText} onChange={(event) => { setTagsText(event.target.value); setDraftStatus('Unsaved changes'); }} disabled={hybridDrafts && (!hybridReady || saving)} />
            {answerFullscreen ? createPortal(
              <div className="answer-workspace is-fullscreen">
                <div className="label-row"><label htmlFor="answer">ANSWER</label><span>Markdown · use headings, lists, quotes, links, and code blocks</span><button type="button" className="answer-expand-button oge-gemini-cleanup-button" onClick={cleanupWithGemini} disabled={aiCleanupBusy || saving || (hybridDrafts && !hybridReady)} title="Ask Gemini to improve clarity and Markdown; review before saving">{aiCleanupBusy ? '✦ Cleaning…' : '✦ Gemini clean up'}</button><button type="button" className="answer-expand-button" onClick={() => setAnswerFullscreen(false)} aria-label="Exit full-screen writing area" title="Exit full screen (Esc)">↙ Exit full screen</button></div>
                <div className="editor-toolbar" aria-label="Answer formatting"><button type="button" onClick={() => insertFormatting('bold')} title="Bold">B</button><button type="button" onClick={() => insertFormatting('code')} title="Inline code">&lt;/&gt;</button><button type="button" onClick={() => insertFormatting('list')} title="Bullet list">• List</button><button type="button" onClick={() => insertFormatting('codeblock')} title="Code block">{'{ }'}</button><span>Formatting shortcuts</span><span className="draft-status" role="status" aria-live="polite">{draftStatus}</span></div>
                <div className="editor-tabs"><button type="button" className={!preview ? 'active' : ''} onClick={() => setPreview(false)}>Write</button><button type="button" className={preview ? 'active' : ''} onClick={() => setPreview(true)}>Preview</button></div>
                {!preview ? <textarea ref={answerRef} form="noteForm" id="answer" rows={6} maxLength={20000} placeholder="Write your note here…" value={answer} onChange={(event) => { setAnswer(event.target.value); setDraftStatus('Unsaved changes'); }} disabled={hybridDrafts && (!hybridReady || saving)} required /> : <div className="answer-preview">{answer ? <div dangerouslySetInnerHTML={{ __html: markdownHtml(answer) }} /> : <p className="preview-placeholder">Nothing to preview yet.</p>}</div>}
                <GeminiNoteReview suggestion={geminiSuggestion} current={currentGeminiDraft}
                  onApply={applyGeminiSuggestion} onCancel={() => setGeminiSuggestion(null)} />
              </div>,
              document.body
            ) : <div className="answer-workspace">
              <div className="label-row"><label htmlFor="answer">ANSWER</label><span>Markdown · use headings, lists, quotes, links, and code blocks</span><button type="button" className="answer-expand-button oge-gemini-cleanup-button" onClick={cleanupWithGemini} disabled={aiCleanupBusy || saving || (hybridDrafts && !hybridReady)} title="Ask Gemini to improve clarity and Markdown; review before saving">{aiCleanupBusy ? '✦ Cleaning…' : '✦ Gemini clean up'}</button><button type="button" className="answer-expand-button" onClick={() => setAnswerFullscreen(true)} aria-label="Expand writing area to full screen" title="Expand writing area">⛶ Expand</button></div>
              <div className="editor-toolbar" aria-label="Answer formatting"><button type="button" onClick={() => insertFormatting('bold')} title="Bold">B</button><button type="button" onClick={() => insertFormatting('code')} title="Inline code">&lt;/&gt;</button><button type="button" onClick={() => insertFormatting('list')} title="Bullet list">• List</button><button type="button" onClick={() => insertFormatting('codeblock')} title="Code block">{'{ }'}</button><span>Formatting shortcuts</span><span className="draft-status" role="status" aria-live="polite">{draftStatus}</span></div>
              <div className="editor-tabs"><button type="button" className={!preview ? 'active' : ''} onClick={() => setPreview(false)}>Write</button><button type="button" className={preview ? 'active' : ''} onClick={() => setPreview(true)}>Preview</button></div>
              {!preview ? <textarea ref={answerRef} id="answer" rows={8} maxLength={20000} placeholder="Write your note here…" value={answer} onChange={(event) => { setAnswer(event.target.value); setDraftStatus('Unsaved changes'); }} disabled={hybridDrafts && (!hybridReady || saving)} required /> : <div className="answer-preview">{answer ? <div dangerouslySetInnerHTML={{ __html: markdownHtml(answer) }} /> : <p className="preview-placeholder">Nothing to preview yet.</p>}</div>}
            </div>}
            {!answerFullscreen && <GeminiNoteReview suggestion={geminiSuggestion} current={currentGeminiDraft}
              onApply={applyGeminiSuggestion} onCancel={() => setGeminiSuggestion(null)} />}
            <p className={'oge-editor-feedback oge-editor-feedback--' + editorFeedback.kind}
              role="status" aria-live="polite">{editorFeedback.label}</p>
            {vaultMode && hybridDrafts && draftStatus && <p className="oge-editor-draft-detail">
              {draftStatus === 'Draft saved' ? 'Draft saved · press Save to finish.' : draftStatus}
            </p>}
            {hybridError && <p role="alert" className="form-error">{hybridError}</p>}
            {hybridDrafts && hybridReady && hybridError && !hybridError.startsWith('Draft conflict:') &&
              <button type="button" className="answer-expand-button" onClick={() => {
                setHybridError('');
                setHybridRetryToken((token) => token + 1);
              }}>Retry draft autosave</button>}
            {error && <p className="form-error" role="alert">{error}{vaultMode && <> <Link href="/vault">Check your connection</Link>.</>}</p>}
            <div className="oge-editor-save-footer">
              <div className="oge-editor-save-meta">
                <span>{editorMetrics.words} {editorMetrics.words === 1 ? 'word' : 'words'} · {editorMetrics.characters.toLocaleString('en-IN')} / 20,000 characters</span>
                <span>Press Save to keep your changes</span>
              </div>
              <button className="submit-button" type="submit"
                disabled={saving || !activeSubject || (hybridDrafts && !hybridReady)}>
                <span>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save note'}</span><span aria-hidden="true">→</span>
              </button>
              {vaultMode && <button className="answer-expand-button" type="button"
                disabled={saving || !activeSubject}
                onClick={saveOffline}>Save offline (sync later)</button>}
              <p className="field-hint">Tip: press Ctrl+Enter (Windows) or ⌘+Enter (Mac) to Save.</p>
            </div>
          </form>
        </section>
      </div>}

      {readerNote && <div className="reader-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { stopLinkScan(); setReaderNote(null); setShareMenuOpen(false); } }}>
        <article className="reader-panel" role="dialog" aria-modal="true" aria-labelledby="readerTitle"
          onTouchStart={(event) => { readerSwipeRef.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }}
          onTouchEnd={(event) => {
            if (!readerSwipeRef.current) return;
            const dx = event.changedTouches[0].clientX - readerSwipeRef.current.x;
            const dy = event.changedTouches[0].clientY - readerSwipeRef.current.y;
            readerSwipeRef.current = null;
            if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.25)
              moveReaderNote(dx < 0 ? 1 : -1);
          }}>
          <div className="reader-toolbar">
            <span className="reader-kicker">NOTE · {(subjects.find((item) => item.slug === readerNote.subjectSlug) || active)?.name || 'LIBRARY'}</span>
            <div className="reader-toolbar-actions">
              <button type="button" className="reader-step-button" disabled={readerIndex <= 0} onClick={() => moveReaderNote(-1)} aria-label="Previous note">‹</button>
              <span className="reader-position" title="Use ← and → keyboard arrows to browse Notes">{readerIndex >= 0 ? (readerIndex + 1) + ' / ' + readerSequence.length + ' · ← →' : ''}</span>
              <button type="button" className="reader-step-button" disabled={readerIndex < 0 || readerIndex >= readerSequence.length - 1} onClick={() => moveReaderNote(1)} aria-label="Next note">›</button>
              <button type="button" className="note-share-button"
                onClick={() => editNote(readerNote)} aria-label={'Edit note: ' + readerNote.heading}>
                ✎ Edit note
              </button>
              <div className="note-share-wrap">
                <button type="button" className="note-share-button" aria-expanded={shareMenuOpen} onClick={() => setShareMenuOpen((open) => !open)}>↗ Share</button>
                {shareMenuOpen && <div className="note-share-menu" role="menu">
                  <button type="button" role="menuitem" onClick={shareReaderNote}><strong>Share note</strong><small>Send text to available apps</small></button>
                  <button type="button" role="menuitem" onClick={printReaderNote}><strong>Print / Save PDF</strong><small>Keep the note formatting</small></button>
                  {vaultMode && <button type="button" role="menuitem" onClick={() => void saveReaderPdfToFiles()} disabled={savingReaderPdf}><strong>{savingReaderPdf ? 'Saving PDF…' : 'Save PDF to My Files'}</strong><small>Store a readable PDF in your private Vault</small></button>}
                </div>}
              </div>
              <button type="button" className="close-button reader-close" onClick={() => { stopLinkScan(); setShareMenuOpen(false); setReaderNote(null); }} aria-label="Close note">×</button>
            </div>
          </div>
          <div className="reader-content">
            <p className="eyebrow">{(subjects.find((item) => item.slug === readerNote.subjectSlug) || active)?.name || 'YOUR LIBRARY'}</p>
            <h2 id="readerTitle">{readerNote.heading}</h2>
            <div className="reader-meta">Saved {savedLabel(readerNote.updatedAt || readerNote.createdAt)}</div>
            <div className="reader-answer">{vaultMode ? <NoteAttachments key={readerNote.id + ":" + readerNote.sha} note={readerNote} notesApi={notesApi} disabled={offlineReadOnly} onSaved={saved => {
              setNotes(existing => mergeSavedVaultNote(existing, saved));
              setReaderNote(current => current?.id === saved.id ? saved : current);
              rememberSavedNote(saved.id);
            }} /> : <div dangerouslySetInnerHTML={{ __html: markdownHtml(readerNote.answer) }} />}</div>
            {(readerNote.tags || []).length > 0 && <div className="reader-tags">{readerNote.tags.map((tag) => <span key={tag} className="tag-chip">{tag}</span>)}</div>}
            <section className="note-links-section" aria-label="Linked notes">
              <h3>Linked notes</h3>
              {vaultMode && <div className="oge-settings-data-actions">
                <button type="button" className="oge-settings-secondary-button"
                  disabled={linkScanBusy} onClick={() => { void scanCompleteLinks(); }}>
                  {linkScanBusy ? 'Scanning…' : 'Check links in entire Vault'}
                </button>
                {linkScanBusy && <button type="button" className="oge-settings-secondary-button"
                  onClick={stopLinkScan}>Stop</button>}
              </div>}
              {vaultMode && linkScanProgress && <p role="status">{linkScanProgress}</p>}
              {readerLinks.outgoing.length ? <ul>{readerLinks.outgoing.map((note) =>
                <li key={note.id}><button type="button" onClick={() => { void openRelatedNote(note); }}>
                  {note.heading} · {subjects.find((item) => item.slug === note.subjectSlug)?.name || 'Subject'} →</button></li>)}</ul>
                : <p>Use [[Exact note heading]] to link Notes. Check the entire Vault to find older or cross-subject links.</p>}
            </section>
            <section className="note-links-section backlinks-section" aria-label="Backlinks">
              <h3>Backlinks</h3>
              {readerLinks.backlinks.length ? <ul>{readerLinks.backlinks.map((note) =>
                <li key={note.id}><button type="button" onClick={() => { void openRelatedNote(note); }}>
                  {note.heading} · {subjects.find((item) => item.slug === note.subjectSlug)?.name || 'Subject'} ↗</button></li>)}</ul>
                : <p>No backlinks found in {linkScan?.complete && linkScan.noteId === readerNote?.id ? 'your complete Vault' : 'loaded Notes'}.</p>}
            </section>
          </div>
        </article>
      </div>}
    </main>
  );
}
