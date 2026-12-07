'use client';
import { useSyncExternalStore } from 'react';

function subscribe(update) {
  window.addEventListener('hashchange', update);
  return () => window.removeEventListener('hashchange', update);
}

export default function ReturnToAndroid() {
  const hash = useSyncExternalStore(subscribe, () => location.hash, () => '');
  const params = new URLSearchParams(hash.slice(1));
  const valid = key => /^[A-Za-z0-9_-]{43}$/.test(params.get(key) || '');
  const link = valid('state') && valid('code') ? 'https://oge.noyau.in/android/open#' +
    new URLSearchParams({ state: params.get('state'), code: params.get('code') }) : '';
  return <main className="shell"><h1>Return to Oge</h1>
    {link ? <a className="oge-primary-link" href={link}>Open the Android app</a> : <p>Start sign-in from the Android app.</p>}
  </main>;
}
