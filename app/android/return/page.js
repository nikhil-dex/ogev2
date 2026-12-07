'use client';
import { useEffect, useState } from 'react';

export default function ReturnToAndroid() {
  const [link, setLink] = useState('');
  useEffect(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    const valid = key => /^[A-Za-z0-9_-]{43}$/.test(params.get(key) || '');
    if (valid('state') && valid('code')) {
      setLink('https://oge.noyau.in/android/open#' + new URLSearchParams({ state: params.get('state'), code: params.get('code') }));
    }
  }, []);
  return <main className="shell"><h1>Return to Oge</h1>
    {link ? <a className="oge-primary-link" href={link}>Open the Android app</a> : <p>Start sign-in from the Android app.</p>}
  </main>;
}
