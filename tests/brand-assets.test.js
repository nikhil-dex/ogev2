import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { siteMetadata, publicEntryMetadata } from '../lib/site-metadata.js';
test('brand PNGs are present and public; metadata and manifest reference them', async () => {
 const read = path => readFile(new URL('../' + path, import.meta.url));
 const proxy = (await read('proxy.js')).toString();
 for (const name of ['favicon.png', 'pwa-icon.png', 'apple-touch-icon.png', 'og-image.png']) {
   const image = await read('public/' + name);
   assert.equal(image.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
   assert.ok(proxy.includes("'/" + name + "'"));
 }
 const manifest = JSON.parse(await read('public/manifest.webmanifest'));
 assert.equal(manifest.icons[0].src, '/pwa-icon.png');
 const root = siteMetadata(null);
 assert.equal(root.icons.icon[0].url, '/favicon.png');
 assert.equal(root.icons.apple[0].url, '/apple-touch-icon.png');
 const share = publicEntryMetadata('https://example.org');
 assert.equal(share.openGraph.images[0].url, 'https://example.org/og-image.png');
 assert.equal(share.twitter.images[0], 'https://example.org/og-image.png');
});
