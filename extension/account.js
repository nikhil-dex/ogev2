const message=document.getElementById('message');
const button=document.getElementById('continue');
function proof(){return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');}
button.addEventListener('click',async()=>{
 button.disabled=true;
 message.textContent='Opening Oge sign-in…';
 button.setAttribute('aria-busy','true');
 try{
  const origin=new URL(decodeURIComponent(location.hash.slice(1)));
  if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||(origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['localhost','127.0.0.1'].includes(origin.hostname))))throw Error('Invalid Oge website.');
  if(!await chrome.permissions.contains({origins:[origin.origin+'/*']}))throw Error('Allow access from the extension popup first.');
  const state=proof(),verifier=proof(),redirect=chrome.identity.getRedirectURL('oge-login');
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
  const challenge=btoa(String.fromCharCode(...digest)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
  const url=new URL('/extension/authorize',origin);
  url.search=new URLSearchParams({state,challenge,redirect}).toString();
  const result=new URL(await chrome.identity.launchWebAuthFlow({url:url.href,interactive:true}));
  if(result.origin+result.pathname!==redirect||result.searchParams.get('state')!==state)throw Error('Sign-in response did not match.');
  message.textContent='Connecting your account…';
  const response=await fetch(origin.origin+'/api/extension/authorize-exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:result.searchParams.get('code'),verifier,redirect}),redirect:'error',cache:'no-store'});
  const data=await response.json();
  if(!response.ok||!/^oge_[A-Za-z0-9_-]{43}$/.test(data.token||''))throw Error(data.error||'Sign-in could not be completed.');
  await chrome.storage.local.set({baseUrl:origin.origin,token:data.token,extensionAccount:data.account});
  await chrome.storage.session.remove(['connectionDraftUrl','connectionDraftToken']);
  message.textContent='Connected. Close this tab and reopen the Oge extension.';
  button.hidden=true;
 }catch(error){message.textContent=error.message||'Sign-in cancelled.';button.disabled=false;}finally{button.removeAttribute('aria-busy');}
});
