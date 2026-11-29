'use client';
import { useEffect, useRef, useState } from 'react';
import { readSessionViewState, sessionViewScope, writeSessionViewState } from '../../lib/session-api-cache.js';

// Keep only view preferences in memory, never form content or editor drafts.
export function useSessionViewState(key, initialValue) {
  const [value, setValue] = useState(initialValue);
  const [restored, setRestored] = useState(false);
  const owner = useRef(null);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      owner.current = sessionViewScope();
      const previous = readSessionViewState(key);
      if (previous !== undefined) setValue(previous);
      setRestored(true);
    });
    return () => { active = false; };
  }, [key]);
  useEffect(() => {
    if (!restored) return;
    owner.current ??= sessionViewScope();
    writeSessionViewState(key, value, owner.current);
  }, [key, value, restored]);
  return [value, setValue];
}

// Restore after the list has rendered; explicit deep links take priority.
export function useSessionScroll(key, ready, deepLinkParam = '') {
  const restored = useRef(false);
  const owner = useRef(null);
  useEffect(() => {
    if (!ready) return;
    owner.current ??= sessionViewScope();
    const stateKey = key + ':scroll';
    const pagePath = window.location.pathname;
    let firstFrame = 0, secondFrame = 0, active = true, listening = false;
    const record = () => {
      if (window.location.pathname === pagePath) writeSessionViewState(stateKey, window.scrollY, owner.current);
    };
    function attach() {
      if (!active) return;
      window.addEventListener('scroll', record, { passive: true });
      listening = true;
    }
    if (!restored.current) {
      const previous = readSessionViewState(stateKey);
      const params = new URLSearchParams(window.location.search);
      const deepLink = deepLinkParam.split(',').some(param => param && params.has(param));
      firstFrame = window.requestAnimationFrame(() => {
        secondFrame = window.requestAnimationFrame(() => {
          if (!active) return;
          if (!deepLink && Number.isFinite(previous)) window.scrollTo({ top: previous, behavior: 'instant' });
          restored.current = true;
          attach();
        });
      });
    } else attach();
    return () => {
      active = false;
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
      if (listening) window.removeEventListener('scroll', record);
    };
  }, [key, ready, deepLinkParam]);
}
