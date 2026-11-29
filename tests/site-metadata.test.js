import test from 'node:test';
import assert from 'node:assert/strict';
import { publicSiteOrigin, siteMetadata, publicEntryMetadata } from '../lib/site-metadata.js';

test('metadata advertises Oge without exposing private pages to search indexing', () => {
 const root = siteMetadata(null);
 assert.equal(root.robots.index, false);
 assert.equal(root.robots.follow, false);
 assert.ok(root.keywords.includes('study timer'));
 assert.equal(root.openGraph.siteName, 'OgeNotes');
 assert.equal(root.twitter.card, 'summary');
 assert.equal(root.metadataBase, undefined);
 const entry = publicEntryMetadata(null);
 assert.equal(entry.robots.index, true);
 assert.equal(entry.alternates, undefined);
});
test('canonical metadata uses only configured HTTPS origin', () => {
 for (const value of ['', 'http://localhost:3000', 'https://localhost', 'https://127.0.0.1', 'https://example.org/path', 'https://user:pass@example.org', 'https://example.org/?q=1']) assert.equal(publicSiteOrigin(value), null);
 const origin = publicSiteOrigin('https://example.org/');
 assert.equal(origin, 'https://example.org');
 assert.equal(siteMetadata(origin).metadataBase.origin, origin);
 assert.equal(publicEntryMetadata(origin).alternates.canonical, origin + '/register');
 assert.equal(publicEntryMetadata(origin).openGraph.url, origin + '/register');
});
