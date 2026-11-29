'use client';
import {useEffect} from 'react';
import {usePathname} from 'next/navigation';
import {clearSessionCache,resumeSessionCache,pauseSessionCache} from '../../lib/session-api-cache.js';
export default function SessionCacheLifecycle(){
 const path=usePathname();
 useEffect(()=>{
  if(path==='/register'||path==='/onboarding')clearSessionCache();
 },[path]);
 useEffect(()=>{
  function clear(){clearSessionCache();}
  function restore(event){if(event.persisted)clear();}
  function authChange(event){if(event.key==='oge-auth-change'||event.key==='nextauth.message')clear();}
  function submit(event){
   if(event.target instanceof Element&&event.target.closest('.oge-settings-signout')) {
    clear();
    try{localStorage.setItem('oge-auth-change',String(Date.now()));}catch{/* optional */}
   }
  }
  function visibility(){if(document.visibilityState==='hidden')pauseSessionCache();else resumeSessionCache();}
  function reconnect(){clearSessionCache();}
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('online',reconnect);
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',restore);
  window.addEventListener('storage',authChange);
  document.addEventListener('submit',submit,true);
  return ()=>{document.removeEventListener('visibilitychange',visibility);window.removeEventListener('online',reconnect);window.removeEventListener('pagehide',clear);window.removeEventListener('pageshow',restore);window.removeEventListener('storage',authChange);document.removeEventListener('submit',submit,true);clear();};
 },[]);
 return null;
}
