import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
test('extension uses bundled Oge branding in all icon surfaces', async () => {
 const read = path => readFile(new URL('../' + path, import.meta.url));
 const asset = await read('extension/icons/oge-logo.png');
 assert.deepEqual(asset, await read('public/oge-favicon.png'));
 const manifest = JSON.parse(await read('extension/manifest.json'));
 assert.equal(manifest.icons['128'], 'icons/oge-logo.png');
 assert.equal(manifest.action.default_icon, 'icons/oge-logo.png');
 assert.ok(manifest.web_accessible_resources.some(item => item.resources.includes('icons/oge-logo.png')));
 assert.match((await read('extension/popup.html')).toString(), /src="icons\/oge-logo.png"/);
 const content = (await read('extension/content.js')).toString();
 assert.ok(content.includes("chrome.runtime.getURL('icons/oge-logo.png')"));
 assert.ok(content.includes('addBrandImage(launcher)'));
 assert.ok(content.includes("addBrandImage(panel.querySelector('[data-oge-logo]'))"));
 assert.match((await read('extension/study-timer-worker.js')).toString(), /iconUrl: 'icons\/oge-logo.png'/);
});
