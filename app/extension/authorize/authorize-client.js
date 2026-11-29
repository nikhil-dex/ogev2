'use client';
import { ActionLoading } from '../../components/loading-feedback.js';
import {useState} from 'react';
export default function AuthorizeExtension({input}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function authorize(){
  setBusy(true);setError('');
  try{
   const res=await fetch('/api/extension/authorize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
   const data=await res.json();
   if(!res.ok)throw new Error(data.error || 'Authorization failed.');
   const target=new URL(input.redirect);
   target.searchParams.set('code',data.code);target.searchParams.set('state',input.state);
   window.location.replace(target.href);
  }catch(e){setError(e.message);setBusy(false);}
 }
 return <><ActionLoading active={busy} label="Authorizing extension…"/><button type="button" disabled={busy} onClick={authorize}>{busy?'Connecting…':'Authorize extension'}</button>{error&&<p role="alert">{error}</p>}</>;
}
