import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('legacy light theme background cannot erase the shared navbar artwork', async () => {
  const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
  const [css, legacy, navbar] = await Promise.all([
    read('app/globals.css'), read('public/extra.css'), read('app/components/site-navbar.js')
  ]);
  assert.match(navbar, /brand-mark oge-artwork-mark/);
  assert.ok(css.includes(".brand-mark.oge-artwork-mark,"));
  assert.ok(css.includes("url('/oge-favicon.png')"));
  assert.ok(legacy.includes(':root:not([data-theme="dark"]) .brand-mark:not(.oge-artwork-mark),'));
  assert.ok(!legacy.includes(':root:not([data-theme="dark"]) .brand-mark,'));
});
