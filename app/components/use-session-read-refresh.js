'use client';
import {useEffect} from 'react';
import {readPolicy} from '../../lib/session-api-cache.js';
// Read-only capture views can refresh safely without replacing editor drafts.
export function useSessionReadRefresh(load,path){
 useEffect(()=>{
  let running=false;
  async function refresh(){
   if(running||document.visibilityState!=='visible')return;
   running=true;
   try{await load(true);}finally{running=false;}
  }
  const ttl=readPolicy(new URL(path,window.location.origin));
  const timer=ttl>0?window.setInterval(()=>void refresh(),ttl):null;
  window.addEventListener('oge-session-read-refresh',refresh);
  return ()=>{if(timer!==null)window.clearInterval(timer);window.removeEventListener('oge-session-read-refresh',refresh);};
 },[load,path]);
}
