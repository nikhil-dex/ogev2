// All OgeNotes requests are made from the extension service worker.
// The floating content script never receives the bearer token or app origin.
importScripts('study-timer-worker.js', 'note-save-worker.js');
const TOKEN_PATTERN = /^oge_[A-Za-z0-9_-]{40,60}$/;
const EXTENSION_ACTIONS = new Set([...JOURNAL_ACTIONS, 'CREATE_QUICK_NOTE', 'CREATE_VAULT_QUICK_NOTE', 'CREATE_VAULT_NOTE', 'UPDATE_VAULT_NOTE', 'SAVE_CURRENT_TAB', 'GET_PROFILE_LINKS', 'VISIT_PROFILE_LINK', 'GET_SUBJECTS', 'GET_NOTES_FOR_SUBJECT', 'APPEND_TO_NOTE', 'GET_THEME', 'SET_THEME', 'STUDY_TIMER', 'CREATE_LEARNING_TRACK', 'CREATE_LESSON_NOTE', 'LOOKUP_LESSON_NOTE', 'LIST_LEARNING_TRACKS', 'WATCH_NEXT_LESSON', 'REFRESH_TRACK_PLAYLIST', 'COMPLETE_NEXT_LESSON', 'UNDO_CURRENT_LESSON', 'OPEN_LEARNING_TRACKS', 'OPEN_VAULT_NOTE']);
const LINK_KINDS = new Set(['github', 'linkedin', 'portfolio']);

function normalizeBase(value) {
  const url = new URL(value);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
    throw new Error('Enter a valid HTTPS OgeNotes origin in the extension popup.');
  }
  return url.origin;
}
async function getConnection() {
  const stored = await chrome.storage.local.get(['baseUrl', 'token']);
  if (!stored.baseUrl || !TOKEN_PATTERN.test(stored.token || '')) {
    throw new Error('Connect the extension from its toolbar popup first.');
  }
  const origin = normalizeBase(stored.baseUrl);
  if (!await chrome.permissions.contains({ origins: [origin + '/*'] })) {
    throw new Error('Grant OgeNotes site permission from the Connect tab.');
  }
  return { origin, token: stored.token };
}
// Successful extension writes notify only tabs on the configured Oge origin.
// The message contains a refresh hint, never tokens, note contents or user data.
async function notifyWorkspaceChanged(origin, path, options) {
  const method = (options.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return;
  const resource = path.split('?')[0];
  const groups = {
    '/api/extension/quick-note': ['capture'],
    '/api/extension/vault-quick-note': ['capture'],
    '/api/extension/notes': ['notes'],
    '/api/extension/vault-note': ['notes'],
    '/api/extension/learning-note': ['notes', 'tracks'],
    '/api/extension/learning-track': ['tracks'],
    '/api/extension/save-link': ['links'],
  }[resource];
  if (!groups || (resource === '/api/extension/learning-note' && JSON.parse(options.body || '{}').mode === 'lookup')) return;
  try {
    const tabs = await chrome.tabs.query({ url: origin + '/*' });
    await Promise.allSettled(tabs.filter(tab => tab.id != null).map(tab =>
      chrome.tabs.sendMessage(tab.id, { type: 'OGE_WORKSPACE_CHANGED', groups })));
  } catch { /* Notification is optional; a completed save must stay successful. */ }
}
async function apiRequest(path, options = {}, connection) {
  const { origin, token } = connection ?? await getConnection();
  const recoverable = path === '/api/extension/vault-note' ||
    path === '/api/extension/vault-quick-note' ||
    (path === '/api/extension/notes' && /^[a-f0-9]{40}$/i.test(JSON.parse(options.body).version));
  const init = {
    ...options, cache: 'no-store', redirect: 'error',
    headers: { Authorization: 'Bearer ' + token, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
  };
  // Only replay writes with a stable capture ID or an exact base revision.
  for (let attempt = 0; ; attempt++) {
    let response, data;
    try {
      response = await fetch(origin + path, init);
      data = await response.json();
    } catch (error) {
      if (recoverable && attempt === 0 && (!response || response.ok || response.status >= 500)) continue;
      if (recoverable) throw new Error('Save could not be confirmed. Check your connection and retry the same note.');
      throw error;
    }
    if (recoverable && attempt === 0 && (response.status >= 500 || (response.ok && data?.confirmed !== true))) continue;
    if (!response.ok) {
      const reason = data?.error || 'OgeNotes could not complete this request.';
      const error = new Error(attempt ? 'The first save response was inconclusive. ' + reason : reason);
      error.rejectedBeforeSave = attempt === 0 && [400, 413, 429].includes(response.status);
      throw error;
    }
    void notifyWorkspaceChanged(origin, path, options).catch(() => {});
    return data;
  }
}
function validWebsiteUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch { return false; }
}
async function handleAction(message, sender, writeConnection) {
  // Only extension-injected content scripts in real tabs can use this channel.
  if (sender.id !== chrome.runtime.id || !sender.tab?.id ||
      !validWebsiteUrl(sender.tab.url) || !EXTENSION_ACTIONS.has(message?.type)) {
    throw new Error('Unsupported extension action.');
  }
  if (!writeConnection && (JOURNALED_WRITES.has(message.type) || JOURNAL_ACTIONS.has(message.type)))
    return withNoteJournal(message, sender);
  if (message.type === 'STUDY_TIMER') return updateLocalStudyTimer(message.action, message.goalMinutes, message.sessionId);
  if (message.type === 'GET_THEME') {
    const stored = await chrome.storage.local.get(['ogeTheme', 'baseUrl']);
    let isOgePage = false;
    try { isOgePage = new URL(sender.tab.url).origin === normalizeBase(stored.baseUrl); }
    catch { /* Not connected yet. */ }
    return { theme: stored.ogeTheme === 'light' ? 'light' : 'dark', isOgePage };
  }
  if (message.type === 'SET_THEME') {
    // Only a page on the user's configured Oge origin may set the global
    // widget theme. Ordinary websites cannot change the stored appearance.
    const { origin } = await getConnection();
    if (new URL(sender.tab.url).origin !== origin || !['dark', 'light'].includes(message.theme)) {
      throw new Error('Only your connected OgeNotes site can change the widget theme.');
    }
    await chrome.storage.local.set({ ogeTheme: message.theme });
    return { theme: message.theme };
  }
  if (message.type === 'GET_NOTES_FOR_SUBJECT') {
    if (typeof message.subjectSlug !== 'string' || !/^[a-f0-9-]{36}$/i.test(message.subjectSlug) ||
        !Number.isSafeInteger(message.offset) || message.offset < 0 || message.offset > 10000)
      throw new Error('Select a subject to browse Notes.');
    const path = '/api/extension/notes?subject=' + encodeURIComponent(message.subjectSlug) +
      '&offset=' + message.offset + (message.selectedId ? '&selected=' + encodeURIComponent(message.selectedId) : '');
    if (message.offset !== 0) return apiRequest(path);
    const connection = await getConnection();
    // Session storage survives service-worker suspension and clears on browser exit.
    // A changed origin or token cannot read another connection's titles.
    const digest = await crypto.subtle.digest('SHA-256',
      new TextEncoder().encode(connection.origin + '|' + connection.token));
    const key = 'notePicker:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    if (message.cachedOnly) {
      const stored = await chrome.storage.session.get(key);
      const entry = stored[key]?.find(item => item.subject === message.subjectSlug);
      return entry && Date.now() - entry.at < 300000 ? entry.page : { notes: [] };
    }
    const page = await apiRequest(path, {}, connection);
    try {
      const stored = await chrome.storage.session.get(key);
      const others = (stored[key] || []).filter(item => item.subject !== message.subjectSlug);
      await chrome.storage.session.set({ [key]: [
        { subject: message.subjectSlug, at: Date.now(), page }, ...others.slice(0, 11),
      ] });
    } catch { /* A cache miss on the next visit does not invalidate the fetched page. */ }
    return page;
  }
  if (message.type === 'APPEND_TO_NOTE') {
    if (typeof message.content !== 'string' || !message.content.trim() ||
        message.content.length > 20000 || typeof message.subjectSlug !== 'string' ||
        typeof message.noteId !== 'string' || typeof message.version !== 'string')
      throw new Error('Choose an existing Note and write something to append.');
    return apiRequest('/api/extension/notes', {
      method: 'POST',
      body: JSON.stringify({ content: message.content, subjectSlug: message.subjectSlug,
        noteId: message.noteId, version: message.version, operationId: message.operationId }),
    }, writeConnection);
  }
  if (message.type === 'CREATE_QUICK_NOTE') {
    const content = message.content;
    if (typeof content !== 'string' || !content.trim() || content.length > 20000) {
      throw new Error('Write a note of up to 20,000 characters.');
    }
    const subjectSlug = message.subjectSlug;
    if (typeof subjectSlug !== 'string' || subjectSlug.length > 100) {
      throw new Error('Choose a valid destination.');
    }
    const data = await apiRequest('/api/extension/quick-note', {
      method: 'POST', body: JSON.stringify({ content, subjectSlug, operationId: message.operationId }),
    }, writeConnection);
    return { confirmed: data.confirmed === true, title: data.title, destination: data.destination, subject: data.subject || null };
  }
  if (message.type === 'CREATE_VAULT_QUICK_NOTE') {
    if (typeof message.content !== 'string' || !message.content.trim() ||
        message.content.length > 20000 ||
        typeof message.captureId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(message.captureId))
      throw new Error('Write a Quick Note before saving.');
    const data = await apiRequest('/api/extension/vault-quick-note', {
      method: 'POST', body: JSON.stringify({
        content: message.content, captureId: message.captureId,
      }),
    }, writeConnection);
    if (data.id !== message.captureId || data.confirmed !== true || data.destination !== 'quick-notes' ||
        !/^[a-f0-9]{40}$/i.test(data.sha || ''))
      throw new Error('Quick Note Save was not confirmed. Keep your editor copy.');
    return { id: data.id, sha: data.sha, title: data.title,
      destination: 'quick-notes', confirmed: true,
      alreadySaved: data.alreadySaved === true };
  }
  if (message.type === 'CREATE_VAULT_NOTE' || message.type === 'UPDATE_VAULT_NOTE') {
    // The explicit GitHub destination is selected only after the subject
    // service reports a connected owner. Keep a stable ID across retries.
    if (typeof message.content !== 'string' || !message.content.trim() ||
        message.content.length > 20000 ||
        typeof message.subjectSlug !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(message.subjectSlug) ||
        typeof message.captureId !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(message.captureId)) {
      throw new Error('Select a subject and write a note of up to 20,000 characters.');
    }
    const updating = message.type === 'UPDATE_VAULT_NOTE';
    if (updating && !/^[a-f0-9]{40}$/i.test(message.sha || ''))
      throw new Error('The saved Note revision is missing. Open the Note in Oge to edit it.');
    const data = await apiRequest('/api/extension/vault-note', {
      method: updating ? 'PUT' : 'POST',
      body: JSON.stringify({
        content: message.content, subjectSlug: message.subjectSlug,
        captureId: message.captureId,
        ...(updating ? { sha: message.sha } : {}),
      }),
    }, writeConnection);
    if (data.id !== message.captureId || data.confirmed !== true || data.destination !== 'vault')
      throw new Error('Could not confirm the save. Keep your text and check the note.');
    if (!/^[a-f0-9]{40}$/i.test(data.sha || ''))
      throw new Error('Could not verify the saved version. Your text is still here.');
    return { id: data.id, sha: data.sha, title: data.title,
      subject: data.subject, destination: 'vault',
      confirmed: true, alreadySaved: data.alreadySaved === true };
  }
  if (message.type === 'OPEN_VAULT_NOTE') {
    // A user-clicked shortcut, never an automatic new tab after Save.
    const id = message.id;
    if (typeof id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
      throw new Error('Invalid saved Note link.');
    const { origin } = await getConnection();
    await chrome.tabs.create({ url: origin + '/vault/notes?note=' + encodeURIComponent(id.toLowerCase()) });
    return { opened: true };
  }
  if (message.type === 'CREATE_LESSON_NOTE' || message.type === 'LOOKUP_LESSON_NOTE') {
    const lookup = message.type === 'LOOKUP_LESSON_NOTE';
    if (typeof message.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(message.id) ||
        (!lookup && (typeof message.content !== 'string' || !message.content.trim() || message.content.length > 19800)))
      throw new Error('Write a lesson Note of up to 19,800 characters.');
    const source = new URL(sender.tab.url);
    const videoId = source.searchParams.get('v');
    const playlistId = source.searchParams.get('list');
    if (source.protocol !== 'https:' || !['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(source.hostname) ||
        source.pathname !== '/watch' || !/^[A-Za-z0-9_-]{11}$/.test(videoId || '') ||
        !/^[A-Za-z0-9_-]{10,120}$/.test(playlistId || '')) throw new Error('Open a tracked playlist video first.');
    return apiRequest('/api/extension/learning-note', { method: 'POST', body: JSON.stringify({ id: message.id, videoId, playlistId, mode: lookup ? 'lookup' : 'save', content: message.content, operationId: message.operationId, expectedTopicKey: message.expectedTopicKey, expectedSubjectSlug: message.expectedSubjectSlug, expectedVideoId: message.expectedVideoId, expectedNoteId: message.expectedNoteId, expectedVersion: message.expectedVersion, playbackSeconds: !lookup && typeof message.playbackSeconds === 'number' && Number.isFinite(message.playbackSeconds) && message.playbackSeconds >= 0 && message.playbackSeconds <= 864000 ? Math.floor(message.playbackSeconds) : null }) }, writeConnection);
  }
  if (message.type === 'LIST_LEARNING_TRACKS') {
    const data = await apiRequest('/api/extension/learning-track');
    return { tracks: Array.isArray(data.tracks) ? data.tracks : [] };
  }
  if (message.type === 'REFRESH_TRACK_PLAYLIST') {
    if (typeof message.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(message.id)) throw new Error('Select a valid track.');
    return apiRequest('/api/extension/learning-track', { method: 'PATCH', body: JSON.stringify({ id: message.id, action: 'refresh-playlist' }) });
  }
  if (message.type === 'COMPLETE_NEXT_LESSON' || message.type === 'UNDO_CURRENT_LESSON') {
    if (typeof message.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(message.id))
      throw new Error('Select a valid track.');
    const source = new URL(sender.tab.url);
    const videoId = source.searchParams.get('v');
    const playlistId = source.searchParams.get('list');
    if (source.protocol !== 'https:' || !['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(source.hostname) ||
        source.pathname !== '/watch' || !/^[A-Za-z0-9_-]{11}$/.test(videoId || '') ||
        !/^[A-Za-z0-9_-]{10,120}$/.test(playlistId || '')) throw new Error('Open a video in this playlist first.');
    const undo = message.type === 'UNDO_CURRENT_LESSON';
    const data = await apiRequest('/api/extension/learning-track', { method: 'PATCH',
      body: JSON.stringify({ id: message.id, videoId, playlistId, action: undo ? 'undo-video' : 'complete-video' }) });
    if (data.saved !== true) throw new Error('Progress was not confirmed.');
    const next = data.next;
    if (!undo && next) {
      try {
        const tab = await chrome.tabs.get(sender.tab.id);
        if (tab.url !== sender.tab.url || next.playlistId !== playlistId ||
            typeof next.videoId !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(next.videoId))
          return { ...data, navigationFailed: true };
        await chrome.tabs.update(sender.tab.id, { url: 'https://www.youtube.com/watch?v=' + next.videoId + '&list=' + playlistId });
      } catch { return { ...data, navigationFailed: true }; }
    }
    return data;
  }
  if (message.type === 'WATCH_NEXT_LESSON') {
    if (typeof message.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(message.id))
      throw new Error('Select a valid learning track.');
    const source = new URL(sender.tab.url);
    const query = new URLSearchParams({ next: message.id });
    if (source.protocol === 'https:' && ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(source.hostname) && source.pathname === '/watch') {
      query.set('video', source.searchParams.get('v') || '');
      query.set('playlist', source.searchParams.get('list') || '');
    }
    const data = await apiRequest('/api/extension/learning-track?' + query.toString());
    if (data.next === null) return { finished: !data.hasUnfinished, noLater: Boolean(data.hasUnfinished), totalVideos: data.totalVideos, stale: data.stale, fetchedAt: data.fetchedAt };
    const next = data.next;
    if (!next || typeof next.videoId !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(next.videoId) ||
        typeof next.playlistId !== 'string' || !/^[A-Za-z0-9_-]{10,120}$/.test(next.playlistId))
      throw new Error('Invalid next lesson.');
    const tab = await chrome.tabs.get(sender.tab.id);
    if (tab.url !== sender.tab.url) throw new Error('The current tab changed. Try Watch next again.');
    await chrome.tabs.update(sender.tab.id, { url: 'https://www.youtube.com/watch?v=' + next.videoId + '&list=' + next.playlistId });
    return { title: next.title, finished: false, totalVideos: data.totalVideos, stale: data.stale, fetchedAt: data.fetchedAt };
  }
  if (message.type === 'CREATE_LEARNING_TRACK') {
    // A malicious web page cannot choose a different URL; use the browser's tab.
    const title = message.title;
    if (typeof title !== 'string' || !title.trim() || title.length > 120)
      throw new Error('Enter a learning track name (up to 120 characters).');
    const videosPerDay = message.videosPerDay;
    if (!Number.isInteger(videosPerDay) || videosPerDay < 1 || videosPerDay > 20)
      throw new Error('Choose valid daily and total video counts.');
    const data = await apiRequest('/api/extension/learning-track', {
      method: 'POST',
      body: JSON.stringify({ url: sender.tab.url, title, videosPerDay, subjectSlug: message.subjectSlug || '' }),
    });
    return { title: data.track.title, totalVideos: data.track.totalVideos };
  }
  if (message.type === 'OPEN_LEARNING_TRACKS') {
    // Never trust a target origin or path from a possibly hostile web page.
    const { origin } = await getConnection();
    await chrome.tabs.create({ url: origin + '/learning-tracks', active: true });
    return { opened: true };
  }
  if (message.type === 'SAVE_CURRENT_TAB') {
    const url = sender.tab.url;
    const data = await apiRequest('/api/extension/save-link', {
      method: 'POST',
      body: JSON.stringify({
        title: (sender.tab.title || url).slice(0, 120), url, description: '',
        category: 'Browser', tags: ['browser'],
      }),
    });
    return { title: data.title };
  }
  if (message.type === 'GET_SUBJECTS') {
    const data = await apiRequest('/api/extension/subjects');
    return { subjects: Array.isArray(data.subjects) ? data.subjects : [],
      vaultReady: data.vaultReady === true };
  }
  if (message.type === 'GET_PROFILE_LINKS') {
    const data = await apiRequest('/api/extension/profile-links');
    // Only validated URLs are returned; no token or account identifiers.
    const links = {};
    for (const kind of LINK_KINDS) {
      if (typeof data.links?.[kind] === 'string') links[kind] = data.links[kind];
    }
    return { links };
  }
  if (message.type === 'VISIT_PROFILE_LINK') {
    if (!LINK_KINDS.has(message.kind)) throw new Error('Unknown profile link.');
    // Always refetch current URL from the server rather than trust a link
    // supplied by a potentially compromised webpage.
    const data = await apiRequest('/api/extension/profile-links');
    const url = data.links?.[message.kind];
    if (typeof url !== 'string' || !validWebsiteUrl(url) || !url.startsWith('https://')) {
      throw new Error('This profile link is unavailable.');
    }
    await chrome.tabs.create({ url, active: true });
    return { opened: true };
  }
  throw new Error('Unsupported extension action.');
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!EXTENSION_ACTIONS.has(message?.type)) return false;
  handleAction(message, sender)
    .then((data) => sendResponse({ ok: true, ...data }))
    .catch((error) => sendResponse({ ok: false, error: error.message || 'Extension request failed.' }));
  return true;
});
