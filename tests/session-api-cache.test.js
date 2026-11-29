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
