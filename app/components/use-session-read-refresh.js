'use client';
import {useEffect} from 'react';
import {readPolicy,verifySessionCacheScope,isSessionReadStale} from '../../lib/session-api-cache.js';
// Read-only capture views can refresh safely without replacing editor drafts.
export function useSessionReadRefresh(load,path,ready=true){
 useEffect(()=>{
  if(!ready)return;
  let running=false,active=true;
  async function refresh(){
   if(!active||running||document.visibilityState!=='visible'||!navigator.onLine)return;
   running=true;
   try{if(await verifySessionCacheScope()&&active)await load(true);}catch{/* Keep existing content on background failure. */}finally{running=false;}
  }
  const ttl=readPolicy(new URL(path,window.location.origin));
  if(isSessionReadStale(path))void refresh();
  const timer=ttl>0?window.setInterval(()=>void refresh(),ttl):null;
  window.addEventListener('oge-session-read-refresh',refresh);
  return ()=>{active=false;if(timer!==null)window.clearInterval(timer);window.removeEventListener('oge-session-read-refresh',refresh);};
 },[load,path,ready]);
}
