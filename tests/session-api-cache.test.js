import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionApiCache,readPolicy} from '../lib/session-api-cache.js';
const origin='https://oge.example';
const json=n=>Response.json({n});
test('revisits reuse data, expired reads refresh, explicit refresh bypasses cache',async()=>{
 let calls=0,time=0;
 const cache=createSessionApiCache({origin,now:()=>time,request:async()=>json(++calls)});
 const read=async(options)=> (await (await cache.fetch('/api/learning-tracks',{},options)).json()).n;
 assert.equal(await read(),1);assert.equal(await read(),1);
 time=61000;assert.equal(await read(),2);assert.equal(await read({force:true}),3);
 cache.clear();assert.equal(await read(),4);
});
test('deduplicates parallel reads and invalidates only related groups',async()=>{
 let calls=0;
 const cache=createSessionApiCache({origin,request:async()=>json(++calls)});
 await Promise.all([cache.fetch('/api/subjects'),cache.fetch('/api/subjects')]);
 assert.equal(calls,1);
 await cache.fetch('/api/saved-links');
 await cache.fetch('/api/notes',{method:'POST'});
 await cache.fetch('/api/saved-links');assert.equal(calls,3);
 await cache.fetch('/api/subjects');assert.equal(calls,4);
});
test('never caches drafts, note detail, cursors, binary files or credential endpoints',()=>{
 for(const path of ['/api/vault/drafts','/api/vault/notes-main?id=a','/api/vault/notes-main?cursor=a','/api/vault/media?action=download','/api/extension-token','/api/auth/session'])
 assert.equal(readPolicy(new URL(path,origin)),0,path);
});
test('in-flight reads cannot repopulate after invalidation or logout',async()=>{
 let resolve,calls=0;
 const cache=createSessionApiCache({origin,request:async()=>{calls++;if(calls===1)return new Promise(r=>{resolve=r;});return json(calls);}});
 const old=cache.fetch('/api/subjects');cache.clear();resolve(json(1));await old;
 assert.equal((await (await cache.fetch('/api/subjects')).json()).n,2);
});
test('failed requests are not cached',async()=>{
 let calls=0;const cache=createSessionApiCache({origin,request:async()=>{calls++;return Response.json({}, {status:503});}});
 await cache.fetch('/api/subjects');await cache.fetch('/api/subjects');assert.equal(calls,2);
});

test('unrelated draft writes leave cached committed notes intact',async()=>{
 let calls=0;const cache=createSessionApiCache({origin,request:async()=>json(++calls)});
 await cache.fetch('/api/subjects');await cache.fetch('/api/vault/drafts',{method:'POST'});
 await cache.fetch('/api/subjects');assert.equal(calls,2);
});
test('return after external activity expires the cache',async()=>{
 let calls=0,time=0;const cache=createSessionApiCache({origin,now:()=>time,request:async()=>json(++calls)});
 await cache.fetch('/api/subjects');cache.pause();time=10000;cache.resume();await cache.fetch('/api/subjects');assert.equal(calls,1);
 cache.pause();time=26000;cache.resume();await cache.fetch('/api/subjects');assert.equal(calls,2);
});

test('force refresh deduplicates concurrent readers',async()=>{
 let calls=0,release;
 const cache=createSessionApiCache({origin,request:async()=>{calls++;return new Promise(r=>{release=r;});}});
 const a=cache.fetch('/api/quick-notes',{}, {force:true});
 const b=cache.fetch('/api/quick-notes',{}, {force:true});
 release(json(1));assert.equal((await (await a).json()).n,1);assert.equal((await (await b).json()).n,1);assert.equal(calls,1);
});

test('stale-enabled revisits display the old snapshot until a forced refresh completes',async()=>{
 let calls=0,time=0;
 const cache=createSessionApiCache({origin,now:()=>time,request:async()=>json(++calls)});
 const path='/api/learning-tracks';
 const read=async(options)=>(await (await cache.fetch(path,{},options)).json()).n;
 assert.equal(await read(),1);
 time=61000;
 assert.equal(cache.isStale(path),true);
 assert.equal(await read({stale:true}),1);
 assert.equal(calls,1);
 assert.equal(await read({force:true}),2);
 assert.equal(cache.isStale(path),false);
 assert.equal(await read({stale:true}),2);
});
test('offline revisits retain expired allowlisted snapshots but never cache private downloads',async()=>{
 let calls=0,time=0,offline=false;
 const cache=createSessionApiCache({origin,now:()=>time,isOffline:()=>offline,request:async()=>{
  calls++;if(offline)throw Error('offline');return json(calls);
 }});
 const path='/api/vault/media?folderId=one';
 await cache.fetch(path);
 time=310000;offline=true;
 assert.equal((await (await cache.fetch(path)).json()).n,1);
 assert.equal(calls,1);
 await assert.rejects(cache.fetch('/api/vault/media?action=download&id=one'),/offline/);
 await assert.rejects(cache.fetch(path,{}, {force:true}),/offline/);
 cache.clear();
 await assert.rejects(cache.fetch(path),/offline/);
});
test('tab return and reconnect mark snapshots stale; writes and logout discard them',async()=>{
 let calls=0,time=0;
 const cache=createSessionApiCache({origin,now:()=>time,request:async()=>json(++calls)});
 const path='/api/saved-links';
 await cache.fetch(path);cache.pause();time=16000;
 assert.equal(cache.resume(),true);
 assert.equal(cache.isStale(path),true);
 assert.equal((await (await cache.fetch(path,{}, {stale:true})).json()).n,1);
 cache.markStale();
 await cache.fetch(path,{method:'POST'});
 assert.equal((await (await cache.fetch(path,{}, {stale:true})).json()).n,3);
 cache.clear();
 assert.equal((await (await cache.fetch(path,{}, {stale:true})).json()).n,4);
});
test('an authorization error on revalidation removes the cached snapshot',async()=>{
 let allowed=true;
 const cache=createSessionApiCache({origin,request:async()=>allowed?json(1):Response.json({}, {status:401})});
 const path='/api/quick-notes';
 await cache.fetch(path);cache.markStale();allowed=false;
 assert.equal((await cache.fetch(path,{}, {force:true})).status,401);
 assert.equal((await cache.fetch(path,{}, {stale:true})).status,401);
});

test('dictionary and Customs cache only their approved list and word requests',async()=>{
 const ttl=path=>readPolicy(new URL(path,origin));
 assert.equal(ttl('/api/vault/customs'),600000);
 assert.equal(ttl('/api/vault/customs?refresh=true'),0);
 assert.equal(ttl('/api/vault/customs?file=a.pdf'),0);
 assert.equal(ttl('/api/word-meaning?word=resilient'),1800000);
 assert.equal(ttl('/api/word-meaning?word=resilient&word=other'),0);
 assert.equal(ttl('/api/word-meaning?word=two+words'),0);
 assert.equal(ttl('/api/gemini-key'),0);
 assert.equal(ttl('/api/auth/session'),0);
 let calls=0;
 const cache=createSessionApiCache({origin,request:async()=>json(++calls)});
 const read=async path=>(await (await cache.fetch(path)).json()).n;
 assert.equal(await read('/api/word-meaning?word=resilient'),1);
 assert.equal(await read('/api/word-meaning?word=curious'),2);
 assert.equal(await read('/api/word-meaning?word=resilient'),1);
 assert.equal(await read('/api/vault/customs'),3);
 cache.invalidate('/api/vault/customs');
 assert.equal(await read('/api/vault/customs'),4);
});

test('editable views guard silent refresh against active editors, writes and expanded pages',async()=>{
 const {readFile}=await import('node:fs/promises');
 const notes=await readFile(new URL('../app/notes/page.js',import.meta.url),'utf8');
 const air=await readFile(new URL('../app/components/personal-quick-notes-panel.js',import.meta.url),'utf8');
 const hook=await readFile(new URL('../app/components/use-session-read-refresh.js',import.meta.url),'utf8');
 assert.match(notes,/!loading && !saving && !noteDialog && !readerNote/);
 assert.match(notes,/!isActive\(\) \|\| epoch !== listReadEpoch.current \|\| expandedLibrary.current \|\| listWrites.current/);
 assert.match(notes,/expandedLibrary.current = true;/);
 assert.match(notes,/invalidateSessionCache\(notesApi\);\s*setReaderNote\(null\)/);
 assert.match(air,/Object.keys\(dirty\).length === 0/);
 assert.match(air,/!isActive\(\) \|\| epoch !== readEpoch.current \|\| writes.current \|\| inFlightRef.current.size/);
 assert.match(air,/document.activeElement\?\.isContentEditable/);
 assert.match(air,/\{ \.\.\.note, content, title: result.title/);
 assert.match(hook,/load\(true,\(\)=>active\)/);
});

test('navigation preferences are isolated by account and cleared on logout',async()=>{
 const {setSessionCacheScope,resetSessionCacheIdentity,sessionViewScope,readSessionViewState,writeSessionViewState}=await import('../lib/session-api-cache.js');
 resetSessionCacheIdentity();
 try {
  writeSessionViewState('notes:subject','ignored',null);
  assert.equal(readSessionViewState('notes:subject'),undefined);
  setSessionCacheScope('account-A');
  const a=sessionViewScope();
  writeSessionViewState('notes:subject','machine-learning',a);
  writeSessionViewState('notes:scroll',320,a);
  assert.equal(readSessionViewState('notes:subject'),'machine-learning');
  assert.equal(readSessionViewState('notes:scroll'),320);
  setSessionCacheScope('account-B');
  assert.equal(readSessionViewState('notes:subject'),undefined);
  writeSessionViewState('notes:subject','old',a);
  assert.equal(readSessionViewState('notes:subject'),undefined);
  const b=sessionViewScope();
  writeSessionViewState('notes:subject','networks',b);
  resetSessionCacheIdentity();
  setSessionCacheScope('account-B');
  assert.equal(readSessionViewState('notes:subject'),undefined);
  writeSessionViewState('notes:subject','old-session',b);
  assert.equal(readSessionViewState('notes:subject'),undefined);
 }finally{resetSessionCacheIdentity();}
});
test('navigation restoration integrates the four browsing modules without storing editor content',async()=>{
 const {readFile}=await import('node:fs/promises');
 const files=['app/notes/page.js','app/saved-links/page.js','app/components/media-library.js','app/learning-tracks/page.js'];
 for(const path of files){
  const source=await readFile(new URL('../'+path,import.meta.url),'utf8');
  assert.match(source,/useSessionViewState\(/);
  assert.match(source,/useSessionScroll\(/);
  assert.doesNotMatch(source,/useSessionViewState\([^\n]*(?:draftContent|editContent|:answer|:heading)/);
 }
 const hook=await readFile(new URL('../app/components/use-session-view-state.js',import.meta.url),'utf8');
 assert.match(hook,/if \(!deepLink && Number.isFinite\(previous\)\)/);
 assert.doesNotMatch(hook,/localStorage|sessionStorage/);
});

test('extension change hints mark only affected cached groups stale and preserve unrelated snapshots',async()=>{
 let calls=0,time=100;
 const cache=createSessionApiCache({origin,now:()=>time,request:async()=>json(++calls)});
 const read=async(path,options)=>(await (await cache.fetch(path,{},options)).json()).n;
 await read('/api/quick-notes');await read('/api/learning-tracks');await read('/api/saved-links');
 cache.markStale(new Set(['capture']));
 assert.equal(cache.isStale('/api/quick-notes'),true);
 assert.equal(cache.isStale('/api/learning-tracks'),false);
 assert.equal(cache.isStale('/api/saved-links'),false);
 assert.equal(await read('/api/quick-notes',{stale:true}),1);
 assert.equal(await read('/api/quick-notes',{force:true}),4);
 assert.equal(await read('/api/saved-links'),3);
 assert.equal(calls,4);
});
test('extension refresh notifications follow successful writes and carry only module hints',async()=>{
 const {readFile}=await import('node:fs/promises');
 const worker=await readFile(new URL('../extension/service-worker.js',import.meta.url),'utf8');
 const content=await readFile(new URL('../extension/content.js',import.meta.url),'utf8');
 const lifecycle=await readFile(new URL('../app/components/session-cache-lifecycle.js',import.meta.url),'utf8');
 assert.match(worker,/if \(!response.ok\) \{[^}]+throw error;\s*\}\s+void notifyWorkspaceChanged/);
 assert.match(worker,/chrome.tabs.query\(\{ url: origin \+ '\/\*' \}\)/);
 assert.match(worker,/\{ type: 'OGE_WORKSPACE_CHANGED', groups \}/);
 assert.match(worker,/method === 'GET' \|\| method === 'HEAD'/);
 assert.match(content,/sender.id !== chrome.runtime.id/);
 assert.match(lifecycle,/invalidateExtensionGroups\(groups\)/);
 assert.match(lifecycle,/navigator.onLine&&await verifySessionCacheScope\(\)/);
});

test('original navigation scenario reuses Notes data and browser reload starts a fresh cache',async()=>{
 let calls=0,time=1000;
 const request=async()=>json(++calls);
 const create=()=>createSessionApiCache({origin,now:()=>time,request});
 let cache=create();
 const notes='/api/vault/notes-main?paged=true&limit=20&order=created-desc';
 const tracks='/api/learning-tracks';
 const read=async path=>(await (await cache.fetch(path)).json()).n;
 // First Notes visit, followed by the first Learning Tracks visit.
 await Promise.all([read('/api/subjects'),read(notes)]);
 assert.equal(calls,2);
 await Promise.all([read('/api/subjects'),read(tracks)]);
 assert.equal(calls,3);
 // Return to Notes, then repeat both module visits.
 for(let i=0;i<5;i++){
  await Promise.all([read('/api/subjects'),read(notes)]);
  await Promise.all([read('/api/subjects'),read(tracks)]);
 }
 assert.equal(calls,3);
 // A new in-memory instance represents a full browser reload.
 cache=create();
 await Promise.all([read('/api/subjects'),read(notes)]);
 assert.equal(calls,5);
});
test('dashboard subject reads are reused and invalidated after note mutations',async()=>{
 let calls=0;
 const cache=createSessionApiCache({origin,request:async()=>json(++calls)});
 const read=async path=>(await (await cache.fetch(path)).json()).n;
 const subject='/api/notes?subject=machine-learning';
 assert.equal(await read(subject),1);
 assert.equal(await read(subject),1);
 await cache.fetch('/api/notes',{method:'POST'});
 assert.equal(await read(subject),3);
 assert.equal(readPolicy(new URL('/api/notes?subject=a&id=private',origin)),0);
 assert.equal(readPolicy(new URL('/api/notes?subject=a&subject=b',origin)),0);
});
test('cache shares dashboard and Notes first-page requests, but not revision-sensitive reads',async()=>{
 let calls=0;
 const cache=createSessionApiCache({origin,request:async()=>json(++calls)});
 const list='/api/vault/notes-main?paged=true&limit=20';
 const detail='/api/vault/notes-main?id=123';
 await Promise.all([cache.fetch(list),cache.fetch(list)]);
 assert.equal(calls,1);
 await cache.fetch(detail);await cache.fetch(detail);
 assert.equal(calls,3);
 await cache.fetch(list);
 assert.equal(calls,3);
});
