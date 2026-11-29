import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readTheme, setAppearanceTheme, subscribeTheme } from '../lib/appearance-theme.js';

function browserWithTheme(initial) {
  const browser = new EventTarget();
  const values = new Map(initial ? [['theme', initial]] : []);
  browser.document = { documentElement: { dataset: { theme: initial || 'dark' } } };
  browser.localStorage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  return browser;
}

test('reading and remounting Settings never replaces the saved light preference', () => {
  const browser = browserWithTheme('light');
  const unsubscribe = subscribeTheme(() => {}, browser);
  assert.equal(readTheme(browser), 'light');
  unsubscribe();
  const stop = subscribeTheme(() => {}, browser);
  assert.equal(readTheme(browser), 'light');
  assert.equal(browser.localStorage.getItem('theme'), 'light');
  assert.equal(browser.document.documentElement.dataset.theme, 'light');
  stop();
});

test('explicit changes immediately update storage, document and mounted controls', () => {
  const browser = browserWithTheme('dark');
  const changes = [];
  const stop = subscribeTheme(() => changes.push(readTheme(browser)), browser);
  setAppearanceTheme('light', browser);
  assert.equal(browser.document.documentElement.dataset.theme, 'light');
  assert.equal(browser.localStorage.getItem('theme'), 'light');
  setAppearanceTheme('invalid', browser);
  assert.deepEqual(changes, ['light']);
  setAppearanceTheme('dark', browser);
  assert.deepEqual(changes, ['light', 'dark']);
  stop();
});

test('theme remains usable when browser storage is unavailable', () => {
  const browser = browserWithTheme('dark');
  browser.localStorage = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  setAppearanceTheme('light', browser);
  assert.equal(readTheme(browser), 'light');
});

test('Settings and header share one theme store without mount-time writes', async () => {
  for (const path of ['../app/settings/settings-client.js', '../app/components/theme-toggle.js']) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.match(source, /const \[theme, setTheme\] = useAppearanceTheme\(\)/);
    assert.doesNotMatch(source, /localStorage\.setItem\('theme'/);
    assert.doesNotMatch(source, /dataset\.theme\s*=/);
  }
});
