import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
test('route fallback and shared action feedback use real state and accessible status',async()=>{
 const [layout,loading,feedback,notes,media,tracks,links,attachment,css]=await Promise.all(['app/layout.js','app/loading.js','app/components/loading-feedback.js','app/notes/page.js','app/components/media-library.js','app/learning-tracks/page.js','app/saved-links/page.js','app/components/note-attachments.js','app/globals.css'].map(read));
 assert.match(layout,/<NavigationProgress/);assert.match(loading,/<LoadingScreen/);
 assert.match(feedback,/role="status"/);assert.match(feedback,/if \(!active\) return null/);
 for(const page of [notes,media,tracks,links,attachment])assert.match(page,/<ActionLoading active=\{/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});
