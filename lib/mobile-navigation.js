import { vaultNotesAvailable, vaultCaptureAvailable, connectedVaultStorageAvailable } from './oge-vault-workspace-routing.js';
import { optionalFeatureEnabled } from './optional-features.js';
import { parseHomeModules, homeModuleVisible } from './home-modules.js';

export function mobileNavigationForAccount(account, env = process.env) {
  const selectedGithub = account.notesStorage === 'github';
  const vaultReady = vaultNotesAvailable(account, env);
  const github = selectedGithub || (account.notesStorage !== 'mongodb' && vaultReady);
  const files = connectedVaultStorageAvailable(account);
  const preferences = parseHomeModules(account.homeModules);
  const enabled = (id) => homeModuleVisible(preferences, id);
  return {
    notesHref: github ? (vaultReady ? '/vault/notes' : '/vault?setup=onboarding') : '/notes',
    revisionHref: github ? (vaultReady ? '/vault/study' : null) : '/revision',
    historyHref: enabled('history') ? (github ? (vaultReady ? '/vault/history' : null) : '/revision-history') : null,
    quickNotes: enabled('quick-notes') && (vaultCaptureAvailable(account, env) || !github),
    airnotes: enabled('airnotes') && (vaultCaptureAvailable(account, env) || !github),
    files: enabled('files') && files,
    customs: enabled('customs') && selectedGithub && files,
    backup: enabled('backup') && selectedGithub && files,
    tracks: enabled('learning-tracks') && env.OGE_LEARNING_TRACKS_PREVIEW === 'true',
    calendar: enabled('calendar'),
    extension: enabled('extension'),
    news: optionalFeatureEnabled(account.optionalFeatures, 'news'),
    dictionary: optionalFeatureEnabled(account.optionalFeatures, 'dictionary'),
  };
}

const WORKSPACE_ROUTES = new Set(['/calendar', '/', '/notes', '/vault', '/vault/notes', '/vault/study', '/vault/history', '/vault/backup', '/vault/capture', '/saved-links', '/quick-notes', '/airnotes', '/revision', '/revision-history', '/learning-tracks', '/profile', '/settings', '/files', '/customs', '/news', '/dictionary', '/extension']);

export function mobileWorkspaceRoute(path) {
  return WORKSPACE_ROUTES.has(path);
}

export function mobileActiveTab(path) {
  if (path === '/') return 'home';
  if (['/notes', '/vault/notes', '/vault', '/vault/capture'].includes(path)) return 'notes';
  if (path === '/saved-links') return 'links';
  if (['/revision', '/vault/study'].includes(path)) return 'study';
  return 'more';
}
