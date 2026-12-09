// Browser-memory only. Explicitly allowlisted JSON reads; mutations and
// revision-sensitive reads always use the network. No global fetch patch.
const SECOND=1000;
const policies=new Map([
 ['/api/subjects',300], ['/api/notes',300], ['/api/vault/notes-main',300],
 ['/api/quick-notes',120], ['/api/vault/quick-notes',120],
 ['/api/personal-quick-notes',120], ['/api/vault/airnotes',120],
 ['/api/saved-links',300], ['/api/vault/media',300],
 ['/api/learning-tracks',60], ['/api/preferences/features',300], ['/api/news',900], ['/api/word-meaning',1800], ['/api/vault/customs',600],
]);
export function sessionReadGroup(path){
 if(path==='/api/subjects'||path==='/api/notes'||path.startsWith('/api/notes/')||path==='/api/vault/notes-main'||path==='/api/vault/subjects/retire')return 'notes';
 if(path.includes('quick-notes')||path.includes('airnotes'))return 'capture';
 if(path==='/api/vault/customs')return 'customs';
 if(path==='/api/word-meaning')return 'dictionary';
 if(path==='/api/saved-links')return 'links';
 if(path==='/api/vault/media')return 'files';
 if(path.startsWith('/api/learning-tracks'))return 'tracks';
 if(path.startsWith('/api/preferences')||path==='/api/news')return 'preferences';
 return null;
}
export function readPolicy(url){
 const seconds=policies.get(url.pathname);
 if(!seconds)return 0;
 const keys=[...url.searchParams.keys()];
 if(url.pathname==='/api/vault/notes-main'){
  if(keys.some(k=>!['paged','limit','order','subject'].includes(k)))return 0;
  if(url.searchParams.has('order')&&url.searchParams.get('order')!=='created-desc')return 0;
  if(url.searchParams.has('subject')&&(url.searchParams.get('order')!=='created-desc'||
   !/^[a-f0-9-]{36}$/i.test(url.searchParams.get('subject'))))return 0;
 }else if(url.pathname==='/api/notes'&&keys.length){
  const subject=url.searchParams.get('subject');
  if(keys.length!==1||keys[0]!=='subject'||!subject||subject.length>120)return 0;
 }else if(url.pathname==='/api/vault/media'){
  if(keys.some(k=>k!=='folderId'))return 0;
 }else if(url.pathname==='/api/word-meaning'){
  const word=url.searchParams.get('word');
  if(keys.length!==1||keys[0]!=='word'||!word||word.length>80||!/^[a-z]+(?:['-][a-z]+)*$/.test(word))return 0;
 }else if(keys.length)return 0;
 return seconds*SECOND;
}
export function createSessionApiCache({request,origin,now=Date.now,maxEntries=48,maxBytes=8*1024*1024,isOffline=()=>false}){
 const entries=new Map(),pending=new Map();
 let generation=0,bytes=0;
 let lastFocus=now();
 function remove(key){const old=entries.get(key);if(old){bytes-=old.bytes;entries.delete(key);}}
 function clear(){generation++;entries.clear();pending.clear();bytes=0;}
 function invalidate(path){
  const affected=sessionReadGroup(path);
  if(!affected){return;}
  const groups=new Set([affected]);
  if(affected==='notes')groups.add('tracks');
  if(affected==='tracks')groups.add('notes');
  if(affected==='files')groups.add('notes');
  if(affected==='notes')groups.add('files');
  generation++;
  for(const key of entries.keys())if(groups.has(sessionReadGroup(new URL(key).pathname)))remove(key);
  pending.clear();
 }
 function store(key,value,ttl){
  const size=value.body.length*2;
  if(maxEntries<1)return;
  if(size>maxBytes)return;
  remove(key);
  while(entries.size>=maxEntries||bytes+size>maxBytes)remove(entries.keys().next().value);
  entries.set(key,{...value,expires:now()+ttl,bytes:size});bytes+=size;
 }
 const response=value=>new Response(value.body,{status:value.status,headers:value.headers});
 async function fetchCached(input,init={},options={}){
  const method=(init.method||'GET').toUpperCase();
  const url=typeof input==='string'?new URL(input,origin):null;
  if(!url||url.origin!==origin||!url.pathname.startsWith('/api/'))return request(input,init);
  if(method!=='GET'&&method!=='HEAD'){
   // Invalidate before and after writes, including ambiguous network failures.
   invalidate(url.pathname);
   try{return await request(input,init);}finally{invalidate(url.pathname);}
  }
  const ttl=readPolicy(url);
  if(method!=='GET'||!ttl||init.signal||init.headers||init.body||init.credentials==='omit')return request(input,init);
  const key=url.href,old=entries.get(key);
  if(!options.force&&old&&(old.expires>now()||options.stale===true||isOffline())){
   entries.delete(key);entries.set(key,old);return response(old);
  }
  if(pending.has(key)){
   const shared=await pending.get(key);
   return shared instanceof Response?shared.clone():response(shared);
  }
  const epoch=generation;
  const work=(async()=>{
   const res=await request(input,{...init,cache:'no-store'});
   if(res.status===401||res.status===403){clear();return res;}
   if(!res.ok||res.redirected||!res.headers.get('content-type')?.includes('application/json'))return res;
   const value={body:await res.clone().text(),status:res.status,headers:[...res.headers]};
   if(epoch===generation)store(key,value,ttl);
   return value;
  })();
  pending.set(key,work);
  try{const result=await work;return result instanceof Response?result.clone():response(result);}
  finally{if(pending.get(key)===work)pending.delete(key);}
 }
 function markStale(groups=null){
  generation++;pending.clear();
  for(const [key,value] of entries)if(!groups||groups.has(sessionReadGroup(new URL(key).pathname)))value.expires=0;
 }
 function isStale(input){const value=entries.get(new URL(input,origin).href);return Boolean(value&&value.expires<=now());}
 function resume(){const time=now(),expired=time-lastFocus>15000;if(expired)markStale();lastFocus=time;return expired;}
 function pause(){lastFocus=now();}
 return {fetch:fetchCached,clear,invalidate,resume,pause,markStale,isStale};
}
let instance=null;
let scope=null;
const navigationState=new Map();
export function sessionViewScope(){return scope===null?null:JSON.stringify([authEpoch,scope]);}
export function readSessionViewState(key){return scope===null?undefined:navigationState.get(key);}
export function writeSessionViewState(key,value,owner){if(owner!==null&&sessionViewScope()===owner)navigationState.set(key,value);}
export function clearSessionViewState(){navigationState.clear();}
let checking=null;
let authEpoch=0;
export function setSessionCacheScope(next){
 if(scope!==next){instance?.clear();clearSessionViewState();scope=next;authEpoch++;}
}
export async function verifySessionCacheScope(){
 if(typeof window==='undefined')return true;
 if(window.navigator.onLine===false)return false;
 if(checking)return checking;
 const epoch=authEpoch;
 const task=(async()=>{
  try{
   const response=await fetch('/api/auth/session',{cache:'no-store',credentials:'same-origin'});
   if(!response.ok)throw Error('Session unavailable');
   const data=await response.json();
   const next=typeof data?.user?.id==='string'?JSON.stringify([data.user.id,data.user.sessionVersion??0]):null;
   if(epoch!==authEpoch)return false;
   if(scope!==null&&scope!==next){setSessionCacheScope(next);window.location.reload();return false;}
   setSessionCacheScope(next);
   return next!==null;
  }catch{if(epoch===authEpoch&&window.navigator.onLine!==false){instance?.clear();}return false;}
 })();
 checking=task;
 try{return await task;}finally{if(checking===task)checking=null;}
}
export function clearSessionCache(){instance?.clear();}
export function markSessionCacheStale(){instance?.markStale();}
export function isSessionReadStale(path){return instance?.isStale(path)??false;}
export function resetSessionCacheIdentity(){instance?.clear();clearSessionViewState();scope=null;authEpoch++;checking=null;}
export function invalidateSessionCache(path){instance?.invalidate(path);}
export function invalidateExtensionGroups(groups){
 const allowed=new Set(groups.filter(name=>['notes','capture','tracks','links'].includes(name)));
 if(allowed.has('notes')||allowed.has('tracks')){allowed.add('notes');allowed.add('tracks');allowed.add('files');}
 if(allowed.size)instance?.markStale(allowed);
}
export function resumeSessionCache(){return instance?.resume()??false;}
export function pauseSessionCache(){instance?.pause();}
export async function sessionFetch(input,init={},options={}){
 if(typeof window==='undefined')return fetch(input,init);
 if(checking&&!await checking&&window.navigator.onLine!==false)return fetch(input,init);
 if(scope===null&&!await verifySessionCacheScope())return fetch(input,init);
 instance??=createSessionApiCache({origin:window.location.origin,request:(...args)=>fetch(...args),isOffline:()=>window.navigator.onLine===false});
 return instance.fetch(input,init,options);
}
