'use client';
import {useEffect} from 'react';
import {usePathname} from 'next/navigation';
import {clearSessionCache,markSessionCacheStale,resetSessionCacheIdentity,invalidateSessionCache,invalidateExtensionGroups,verifySessionCacheScope,resumeSessionCache,pauseSessionCache} from '../../lib/session-api-cache.js';
export default function SessionCacheLifecycle(){
 const path=usePathname();
 useEffect(()=>{
  if(path==='/register'||path==='/onboarding')resetSessionCacheIdentity();
 },[path]);
 useEffect(()=>{
  function clear(){clearSessionCache();}
  function restore(event){if(event.persisted)clear();}
  function authChange(event){if(event.key==='oge-auth-change'||event.key==='nextauth.message'){clear();void verifySessionCacheScope();}}
  function submit(event){
   if(event.target instanceof HTMLFormElement&&event.target.closest('.oge-settings-interest-form')){
    invalidateSessionCache('/api/preferences/features');
   }
   if(event.target instanceof Element&&event.target.closest('.oge-settings-signout')) {
    resetSessionCacheIdentity();
    try{localStorage.setItem('oge-auth-change',String(Date.now()));}catch{/* optional */}
   }
  }
  async function refreshVisible(){if(await verifySessionCacheScope())window.dispatchEvent(new Event('oge-session-read-refresh'));}
  function visibility(){if(document.visibilityState==='hidden')pauseSessionCache();else {const expired=resumeSessionCache();if(expired||hiddenChange){hiddenChange=false;void refreshVisible();}else void verifySessionCacheScope();}}
  function reconnect(){markSessionCacheStale();void refreshVisible();}
  let lastHint=0,hiddenChange=false;
  const pendingGroups=new Set();
  let hintTimer=null;
  function extensionChanged(event){
   let groups;
   try{groups=JSON.parse(event.detail);}catch{return;}
   if(!Array.isArray(groups))return;
   const allowed=['notes','capture','tracks','links'];
   for(const group of groups)if(allowed.includes(group))pendingGroups.add(group);
   if(!pendingGroups.size||hintTimer!==null)return;
   hintTimer=window.setTimeout(async()=>{
    hintTimer=null;
    const groups=[...pendingGroups];pendingGroups.clear();
    // Invalidate even in a hidden tab; visible views refresh after session verification.
    invalidateExtensionGroups(groups);
    lastHint=Date.now();
    if(document.visibilityState==='visible'&&navigator.onLine&&await verifySessionCacheScope())
     window.dispatchEvent(new CustomEvent('oge-session-read-refresh',{detail:groups.includes('notes')||groups.includes('tracks')?[...new Set([...groups,'notes','tracks','files'])]:groups}));
    else hiddenChange=true;
   },Math.max(150,1500-(Date.now()-lastHint)));
  }
  window.addEventListener('oge-extension-workspace-changed',extensionChanged);
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('online',reconnect);
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',restore);
  window.addEventListener('storage',authChange);
  document.addEventListener('submit',submit,true);
  return ()=>{if(hintTimer!==null)window.clearTimeout(hintTimer);window.removeEventListener('oge-extension-workspace-changed',extensionChanged);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('online',reconnect);window.removeEventListener('pagehide',clear);window.removeEventListener('pageshow',restore);window.removeEventListener('storage',authChange);document.removeEventListener('submit',submit,true);};
 },[]);
 return null;
}
