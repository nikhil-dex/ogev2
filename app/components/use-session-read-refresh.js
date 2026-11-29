'use client';
import {useEffect} from 'react';
import {readPolicy,verifySessionCacheScope,isSessionReadStale,sessionReadGroup} from '../../lib/session-api-cache.js';
// Consumers may use the active callback to discard reads after an editor opens or a view unmounts.
export function useSessionReadRefresh(load,path,ready=true){
 useEffect(()=>{
  if(!ready)return;
  let running=false,active=true,queued=false;
  async function refresh(event){
   const groups=event?.detail;
   if(Array.isArray(groups)&&!groups.includes(sessionReadGroup(new URL(path,window.location.origin).pathname)))return;
   if(!active||document.visibilityState!=='visible'||!navigator.onLine)return;
   if(running){queued=true;return;}
   running=true;
   try{if(await verifySessionCacheScope()&&active)await load(true,()=>active);}catch{/* Keep existing content on background failure. */}finally{running=false;if(active&&queued){queued=false;void refresh();}}
  }
  const ttl=readPolicy(new URL(path,window.location.origin));
  if(isSessionReadStale(path))void refresh();
  const timer=ttl>0?window.setInterval(()=>void refresh(),ttl):null;
  window.addEventListener('oge-session-read-refresh',refresh);
  return ()=>{active=false;if(timer!==null)window.clearInterval(timer);window.removeEventListener('oge-session-read-refresh',refresh);};
 },[load,path,ready]);
}
