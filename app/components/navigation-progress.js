'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
export default function NavigationProgress() {
  const path=usePathname();
  const [pending,setPending]=useState(null);
  useEffect(()=>{
    let timer;
    function begin(event){
      if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
      const anchor=event.target instanceof Element?event.target.closest('a[href]'):null;
      if(!anchor||anchor.hasAttribute('download')||(anchor.target&&anchor.target!=='_self'))return;
      const url=new URL(anchor.href,location.href);
      if(url.origin!==location.origin||url.pathname===location.pathname||url.pathname.startsWith('/api/'))return;
      clearTimeout(timer);
      setPending({from:location.pathname});
      timer=setTimeout(()=>setPending(null),15000);
    }
    function reset(){clearTimeout(timer);setPending(null);}
    document.addEventListener('click',begin);
    window.addEventListener('pageshow',reset);
    window.addEventListener('popstate',reset);
    return ()=>{clearTimeout(timer);document.removeEventListener('click',begin);window.removeEventListener('pageshow',reset);window.removeEventListener('popstate',reset);};
  },[]);
  return pending?.from===path?<div className="oge-navigation-progress" role="status" aria-label="Opening page"><i /></div>:null;
}
