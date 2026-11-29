const DEFAULT_OGE_ORIGIN = 'https://oge.noyau.in';
const $ = (id) => document.getElementById(id);
const baseUrl = $('baseUrl');
const tokenInput = $('token');
const categoryInput = $('category');
const statusEl = $('status');
const draftKeys = ['connectionDraftUrl', 'connectionDraftToken'];
const touched = new Set();
let loadingSettings = true;
let draftWrites = Promise.resolve();
let activeConnection = null;
function rememberField(key, field, onChange) {
  field.addEventListener('input', () => {
    touched.add(key);
    onChange?.();
    // Dispatch immediately: the popup may close as soon as focus moves.
    const write = chrome.storage.session.set({ [key]: field.value });
    draftWrites = Promise.allSettled([draftWrites, write]);
    write.catch(() => status('Could not retain this field. Keep the popup open until saving.', true));
  });
}
rememberField(draftKeys[0], baseUrl, updateOriginLabel);
rememberField(draftKeys[1], tokenInput);
function updateOriginLabel() {
  $('connectionOrigin').textContent = baseUrl.value.trim() || DEFAULT_OGE_ORIGIN;
}
$('useDefaultWebsite').addEventListener('click', () => {
  baseUrl.value = DEFAULT_OGE_ORIGIN;
  baseUrl.dispatchEvent(new Event('input'));
  // Never reuse a token from a different installation.
  tokenInput.value = '';
  tokenInput.dispatchEvent(new Event('input'));
});
async function clearConnectionDraft() {
  await draftWrites;
  await chrome.storage.session.remove(draftKeys);
}

const TOOLS = Object.freeze({
  save: { button: 'toolSave', panel: 'savePanel' },
  links: { button: 'toolLinks', panel: 'linksPanel' },
  connect: { button: 'toolConnect', panel: 'connectPanel' },
});
const LINK_LABELS = Object.freeze({ github: 'GitHub', linkedin: 'LinkedIn', portfolio: 'Portfolio' });

function status(message, error = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle('error', error);
}
function normalizeBase(value) {
  if (!value.trim()) return DEFAULT_OGE_ORIGIN;
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error('Enter a complete website address, including https://.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw new Error('Use a valid app origin without a path.');
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('Remote app connections must use HTTPS.');
  }
  return url.origin;
}
async function ensureHostPermission(origin) {
  const granted = await chrome.permissions.contains({ origins: [origin + '/*'] });
  if (granted) return true;
  return chrome.permissions.request({ origins: [origin + '/*'] });
}
function renderAccount(account) {
  const connected = Boolean(activeConnection);
  $('accountHeading').textContent = connected ? 'Your workspace.' : 'Welcome to Oge.';
  $('accountDescription').textContent = connected ? 'Manage your browser connection.' : 'Sign in to capture notes, save links and track your learning.';
  $('accountState').textContent = connected ? (account?.name || 'Connected account') + (account?.storage ? ' · ' + account.storage : '') : 'Not connected';
  $('connectionBadge').textContent = connected ? 'Connected' : 'Signed out';
  $('connectionBadge').classList.toggle('connected', connected);
  $('signInExtension').textContent = connected ? 'Reconnect account →' : 'Sign in to Oge →';
  $('signInExtension').classList.toggle('secondary', connected);
  $('signInExtension').hidden = false;
  $('signOutExtension').hidden = !connected;
  $('signinNote').textContent = connected ? 'Sign out here without signing out of the Oge website.' : 'No manual token or website address needed.';
}
async function loadSettings() {
  const [saved, draft] = await Promise.all([
    chrome.storage.local.get(['baseUrl', 'token', 'category', 'extensionAccount']),
    chrome.storage.session.get(draftKeys),
  ]);
  activeConnection = saved.baseUrl && saved.token ? { origin:saved.baseUrl, token:saved.token } : null;
  if (!touched.has(draftKeys[0])) baseUrl.value = draft[draftKeys[0]] ?? saved.baseUrl ?? DEFAULT_OGE_ORIGIN;
  if (!touched.has(draftKeys[1])) tokenInput.value = draft[draftKeys[1]] ?? saved.token ?? '';
  updateOriginLabel();
  if (baseUrl.value !== DEFAULT_OGE_ORIGIN || draftKeys.some(key => Object.hasOwn(draft,key))) $('advancedConnection').open = true;
  if (saved.category) categoryInput.value = saved.category;
  if (!saved.baseUrl || !saved.token) showTool('connect');
  else if (touched.size || draftKeys.some(key => Object.hasOwn(draft,key))) showTool('connect');
  renderAccount(saved.extensionAccount);
  loadingSettings = false;
}
function getConnection(useDraft = false) {
  if (loadingSettings) throw new Error('Connection settings are loading.');
  if (!useDraft) {
    if (!activeConnection) throw new Error('Sign in to Oge first, under Account.');
    return { origin:normalizeBase(activeConnection.origin), token:activeConnection.token };
  }
  const origin = normalizeBase(baseUrl.value);
  const token = tokenInput.value.trim();
  if (activeConnection && origin !== normalizeBase(activeConnection.origin) && token === activeConnection.token) {
    throw new Error('Use a new token or sign in for this website.');
  }
  if (!/^oge_[A-Za-z0-9_-]{40,60}$/.test(token)) {
    throw new Error('Enter a valid manual token or sign in under Account.');
  }
  return { origin, token };
}
function showTool(selected) {
  for (const [key, item] of Object.entries(TOOLS)) {
    const active = key === selected;
    $(item.panel).hidden = !active;
    $(item.button).classList.toggle('active', active);
    $(item.button).setAttribute('aria-expanded', String(active));
  }
  status('');
}
function renderProfileLinks(links) {
  const list = $('linksList');
  list.replaceChildren();
  const entries = Object.entries(LINK_LABELS).filter(([key]) => typeof links?.[key] === 'string');
  if (!entries.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'No social or portfolio links saved yet. Add them on your OgeNotes Profile page.';
    list.append(empty);
    return;
  }
  for (const [key, label] of entries) {
    const url = links[key];
    const row = document.createElement('div');
    row.className = 'link-item';
    const details = document.createElement('div');
    details.className = 'link-details';
    const title = document.createElement('strong');
    title.textContent = label;
    const address = document.createElement('span');
    address.className = 'link-address';
    address.textContent = url;
    address.title = url;
    details.append(title, address);
    const actions = document.createElement('div');
    actions.className = 'link-actions';
    const copy = document.createElement('button');
    copy.className = 'secondary mini-button';
    copy.type = 'button';
    copy.textContent = 'Copy';
    copy.setAttribute('aria-label', 'Copy ' + label + ' URL');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url);
        status(label + ' URL copied.');
      } catch {
        status('Could not copy the ' + label + ' link.', true);
      }
    });
    const visit = document.createElement('button');
    visit.className = 'mini-button';
    visit.type = 'button';
    visit.textContent = 'Visit ↗';
    visit.setAttribute('aria-label', 'Visit ' + label + ' in a new tab');
    visit.addEventListener('click', async () => {
      try {
        const safe = new URL(url);
        if (safe.protocol !== 'https:') throw new Error('Invalid URL');
        await chrome.tabs.create({ url: safe.href });
      } catch {
        status('Could not open the ' + label + ' link.', true);
      }
    });
    actions.append(copy, visit);
    row.append(details, actions);
    list.append(row);
  }
}
async function loadProfileLinks() {
  const list = $('linksList');
  list.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'empty';
  loading.textContent = 'Loading profile links…';
  list.append(loading);
  $('refreshLinks').disabled = true;
  try {
    const { origin, token } = getConnection();
    if (!await ensureHostPermission(origin)) throw new Error('Allow the OgeNotes app connection to read your links.');
    const response = await fetch(origin + '/api/extension/profile-links', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
      redirect: 'error',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not load profile links.');
    renderProfileLinks(data.links);
  } catch (error) {
    list.replaceChildren();
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'Unable to load profile links.';
    list.append(empty);
    status(error.message || 'Could not load profile links.', true);
  } finally {
    $('refreshLinks').disabled = false;
  }
}
$('toolSave').addEventListener('click', () => showTool('save'));
$('toolLinks').addEventListener('click', () => {
  showTool('links');
  void loadProfileLinks();
});
$('toolConnect').addEventListener('click', () => showTool('connect'));
$('signInExtension').addEventListener('click', async () => {
  const actionButton = $('signInExtension');
  if (actionButton.disabled) return;
  actionButton.disabled = true;
  actionButton.setAttribute('aria-busy','true');
  status('Opening sign-in…');
  try {
  try {
    const origin = normalizeBase(baseUrl.value);
    if (!await ensureHostPermission(origin)) throw new Error('Allow access to your Oge website first.');
    await chrome.tabs.create({url:chrome.runtime.getURL('account.html') + '#' + encodeURIComponent(origin)});
    status('Complete sign-in in the opened tab.');
  } catch(error) { status(error.message, true); }
  } finally { actionButton.disabled = false; actionButton.setAttribute('aria-busy','false'); }
});
$('signOutExtension').addEventListener('click', async () => {
  const actionButton = $('signOutExtension');
  if (actionButton.disabled) return;
  actionButton.disabled = true;
  actionButton.setAttribute('aria-busy','true');
  status('Signing out…');
  try {
  if (!window.confirm('Sign out of this extension?')) return;
  try {
    await chrome.storage.local.remove(['baseUrl','token','extensionAccount']);
    await clearConnectionDraft();
    activeConnection = null;
    tokenInput.value = '';
    baseUrl.value = DEFAULT_OGE_ORIGIN;
    updateOriginLabel();
    $('advancedConnection').open = false;
    renderAccount();
    status('Signed out of this extension. Your website session is unchanged.');
  } catch(error) { status(error.message,true); }
  } finally { actionButton.disabled = false; actionButton.setAttribute('aria-busy','false'); }
});
$('refreshLinks').addEventListener('click', () => void loadProfileLinks());

$('saveSettings').addEventListener('click', async () => {
  const actionButton = $('saveSettings');
  if (actionButton.disabled) return;
  actionButton.disabled = true;
  actionButton.setAttribute('aria-busy','true');
  status('Saving connection…');
  try {
  try {
    const { origin, token } = getConnection(true);
    if (!await ensureHostPermission(origin)) throw new Error('Allow this site in the extension permission prompt to connect.');
    await chrome.storage.local.set({ baseUrl: origin, token, category: categoryInput.value.trim().slice(0, 40) });
    await chrome.storage.local.remove(['extensionAccount']);
    activeConnection = { origin, token };
    await clearConnectionDraft();
    baseUrl.value = origin;
    updateOriginLabel();
    renderAccount();
    status('Connection saved in this browser.');
  } catch (error) { status(error.message || 'Could not save settings.', true); }
  } finally { actionButton.disabled = false; actionButton.setAttribute('aria-busy','false'); }
});
$('resetExtension').addEventListener('click', async () => {
  if (!window.confirm('Reset this OgeNotes extension on this browser? This clears its saved connection and category. Your notes remain safe. This does NOT revoke the token on the server.')) return;
  const button = $('resetExtension');
  button.disabled = true;
  try {
    // Remove the extension's connection and preferences, not the user's server data.
    await chrome.storage.local.remove(['baseUrl', 'token', 'category', 'extensionAccount']);
    await clearConnectionDraft();
    activeConnection = null;
    baseUrl.value = DEFAULT_OGE_ORIGIN;
    updateOriginLabel();
    $('advancedConnection').open = false;
    renderAccount();
    showTool('connect');
    tokenInput.value = '';
    categoryInput.value = 'Browser';
    $('linksList').replaceChildren();
    status('Extension reset on this browser. Generate a new token or reconnect under Connect. Revoke the old token from OgeNotes if it must be invalidated.');
  } catch (error) {
    status(error.message || 'Could not reset extension settings.', true);
  } finally {
    button.disabled = false;
  }
});

$('saveTab').addEventListener('click', async () => {
  const actionButton = $('saveTab');
  if (actionButton.disabled) return;
  actionButton.disabled = true;
  actionButton.setAttribute('aria-busy','true');
  status('Saving tab…');
  try {
  try {
    const { origin, token } = getConnection();
    if (!await ensureHostPermission(origin)) throw new Error('Allow this site in the extension permission prompt to connect.');
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !/^https?:\/\//i.test(tab.url)) throw new Error('This browser page cannot be saved. Open a normal website first.');
    const saved = await chrome.storage.local.get(['category']);
    const response = await fetch(origin + '/api/extension/save-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ title: (tab.title || tab.url).slice(0, 120), url: tab.url, description: '', category: (categoryInput.value || saved.category || 'Browser').slice(0, 40), tags: ['browser'] }),
      redirect: 'error',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not save this tab.');
    await chrome.storage.local.set({ baseUrl: origin, token, category: categoryInput.value.trim().slice(0, 40) });
    status('Saved “' + data.title + '” to OgeNotes.');
  } catch (error) { status(error.message || 'Could not save this tab.', true); }
  } finally { actionButton.disabled = false; actionButton.setAttribute('aria-busy','false'); }
});
loadSettings().catch(() => status('Could not load saved settings.', true));
