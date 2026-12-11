'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { activityDay, activityModuleForPath } from '../../lib/workspace-activity.js';

export default function WorkspaceActivityTracker() {
  const path = usePathname();
  const activity = useRef({ day: '', visits: new Map() });

  useEffect(() => {
    const moduleId = activityModuleForPath(path);
    if (!moduleId) {
      if (path === '/register' || path === '/onboarding') activity.current.visits.clear();
      return;
    }

    function track() {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      const day = activityDay();
      if (activity.current.day !== day) activity.current = { day, visits: new Map() };
      const { visits } = activity.current;
      const now = Date.now();
      if ((visits.get(moduleId) ?? 0) > now) return;

      // Suppress duplicate visits while the request is running. If it fails,
      // the next visit or interaction can retry after a short delay.
      visits.set(moduleId, Infinity);
      void fetch('/api/workspace-activity', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module: moduleId }),
      }).then(response => {
        if (response.status === 204) return;
        visits.set(moduleId, Date.now() + 60_000);
      }).catch(() => { visits.set(moduleId, Date.now() + 60_000); });
    }

    track();
    document.addEventListener('visibilitychange', track);
    document.addEventListener('pointerdown', track, { passive: true });
    document.addEventListener('keydown', track);
    window.addEventListener('pageshow', track);
    window.addEventListener('online', track);
    return () => {
      document.removeEventListener('visibilitychange', track);
      document.removeEventListener('pointerdown', track);
      document.removeEventListener('keydown', track);
      window.removeEventListener('pageshow', track);
      window.removeEventListener('online', track);
    };
  }, [path]);

  return null;
}
