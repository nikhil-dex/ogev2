// The root document and browser preference are shared by every route.
const THEME_EVENT = 'oge-theme-change';
export function validTheme(value) { return value === 'light' || value === 'dark'; }

export function readTheme(browser = globalThis.window) {
  if (!browser) return 'dark';
  try {
    const saved = browser.localStorage.getItem('theme');
    if (validTheme(saved)) return saved;
  } catch { /* Browser storage may be unavailable. */ }
  const applied = browser.document.documentElement.dataset.theme;
  return validTheme(applied) ? applied : 'dark';
}

export function setAppearanceTheme(theme, browser = globalThis.window) {
  if (!browser || !validTheme(theme)) return;
  browser.document.documentElement.dataset.theme = theme;
  try { browser.localStorage.setItem('theme', theme); } catch { /* Preserve the in-tab choice. */ }
  browser.dispatchEvent(new Event(THEME_EVENT));
}

export function subscribeTheme(callback, browser = globalThis.window) {
  if (!browser) return () => {};
  function sync(event) {
    if (event.type === 'storage' && event.key !== 'theme' && event.key !== null) return;
    browser.document.documentElement.dataset.theme = readTheme(browser);
    callback();
  }
  browser.addEventListener(THEME_EVENT, callback);
  browser.addEventListener('storage', sync);
  browser.addEventListener('pageshow', sync);
  return () => {
    browser.removeEventListener(THEME_EVENT, callback);
    browser.removeEventListener('storage', sync);
    browser.removeEventListener('pageshow', sync);
  };
}
