// The journal survives a tab reload and service-worker suspension. It is scoped
// to the connection, tab and source page; lookups never expose bearer tokens.
const JOURNAL_ACTIONS = new Set(['PENDING_NOTE_SAVE', 'RETRY_NOTE_SAVE', 'CLEAR_NOTE_SAVE']);
const JOURNALED_WRITES = new Set(['CREATE_VAULT_NOTE', 'UPDATE_VAULT_NOTE', 'CREATE_VAULT_QUICK_NOTE',
  'CREATE_QUICK_NOTE', 'APPEND_TO_NOTE', 'CREATE_LESSON_NOTE']);

async function withNoteJournal(message, sender) {
  const connection = await getConnection();
  const page = new URL(sender.tab.url);
  page.hash = '';
  const scope = JSON.stringify([connection.origin, connection.token, sender.tab.id, page.href]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
  const key = 'pendingNote:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return navigator.locks.request(key, async () => {
    let pending = (await chrome.storage.session.get(key))[key];
    if (message.type === 'PENDING_NOTE_SAVE')
      return pending ? { operationId: pending.id, content: pending.message.content } : {};
    if (message.type === 'CLEAR_NOTE_SAVE') {
      if (pending && message.operationId === pending.id) await chrome.storage.session.remove(key);
      return {};
    }
    const isRetry = Boolean(pending);
    if (message.type === 'RETRY_NOTE_SAVE') {
      if (!pending || pending.id !== message.operationId) throw new Error('This pending save is no longer available.');
    } else if (pending) {
      if (JSON.stringify(message) !== JSON.stringify(pending.message))
        throw new Error('Check the previous save before starting another.');
    } else {
      pending = { id: crypto.randomUUID(), message };
      await chrome.storage.session.set({ [key]: pending });
    }
    if (!pending.result) {
      let result;
      try {
        result = await handleAction({ ...pending.message, operationId: pending.id }, sender, connection);
      } catch (error) {
        // A rejected retry says nothing about the original attempt.
        if (!isRetry && error.rejectedBeforeSave) await chrome.storage.session.remove(key);
        throw error;
      }
      if (result.confirmed !== true) throw new Error('Save could not be confirmed.');
      pending.result = result;
      await chrome.storage.session.set({ [key]: pending });
    }
    return { ...pending.result, operationId: pending.id };
  });
}
