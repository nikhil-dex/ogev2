'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { calendarTypes } from '../../lib/study-calendar.js';
import colors from '../calendar/study-calendar.module.css';
import styles from './calendar-strip.module.css';

const monthName = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function CalendarStrip({ data: initial, loading = false }) {
  const [latest, setLatest] = useState(null);
  const data = latest !== null && latest.initial === initial ? latest.widget : initial;
  useEffect(() => {
    if (loading) return;
    const controller = new AbortController();
    let timer, missedMidnight = false, running = false, lastRead = Date.now();
    function schedule(midnight) {
      clearTimeout(timer);
      const delay = Date.parse(midnight) - Date.now();
      // A stale deadline (or a fast client clock) must not become a retry loop.
      if (delay > 0) timer = setTimeout(() => {
        missedMidnight = true;
        void refresh();
      }, delay);
    }
    async function refresh() {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      missedMidnight = false;
      lastRead = Date.now();
      try {
        const response = await fetch('/api/calendar/widget', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const widget = await response.json();
        if (controller.signal.aborted) return;
        setLatest({ initial, widget });
        if (widget.enabled) schedule(widget.nextMidnight);
      } catch { /* Keep the displayed reminders during a temporary outage. */ }
      finally { running = false; }
    }
    function visible() {
      if (document.visibilityState === 'visible' && (missedMidnight || Date.now() - lastRead >= 30000)) void refresh();
    }
    schedule(initial?.nextMidnight);
    document.addEventListener('visibilitychange', visible);
    return () => { controller.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', visible); };
  }, [initial, loading]);
  if (data?.enabled === false) return null;
  return <aside className={styles.strip} aria-label="Study calendar reminders">
    <Link href="/calendar" className={styles.name}>Study Calendar ↗</Link>
    {data && <Link href="/calendar" aria-label="Open activity calendar" className={styles.months}>
      {data.months.map(month => <span className={styles.month} key={month.month}>
        <strong>{monthName.format(Date.parse(month.month + '-01'))}</strong>
        <span className={styles.grid}>{month.days.map((day, i) =>
          <span key={day.date} title={[day.date, ...(day.observances || []).map(item => item.name), ...(day.saved ? ['Notes saved'] : []), ...day.types.map(type => calendarTypes[type])].join(' · ')}
            className={[styles.cell, colors[day.observances?.[0]?.kind] || (day.saved ? colors.saved : colors[day.types[0]] || styles.empty), day.saved && day.observances?.length && styles.savedEdge, day.date === data.today ? styles.today : ''].filter(Boolean).join(' ')}
            style={{ gridRow: (month.mondayOffset + i) % 7 + 1, gridColumn: Math.floor((month.mondayOffset + i) / 7) + 1 }}>
            {(day.saved || day.observances?.length > 0) && day.types.length > 0 && <i className={colors[day.types[0]]} />}
          </span>)}</span>
      </span>)}
    </Link>}
    {loading ? <span role="status">Loading reminders…</span>
      : !data ? <span>Reminders unavailable. <Link href="/calendar">Open calendar</Link></span>
      : data.upcoming.length === 0 ? <span>No upcoming reminders</span>
      : <div className={styles.events}>{data.upcoming.map(event =>
        <Link className={styles.event} key={event.id} href={event.href} title={event.category + ' · ' + event.title + ' · ' + event.date}>
          <i className={colors[event.type]} /><span><small>{event.daysUntil === 0 ? 'Today' : event.daysUntil === 1 ? 'Tomorrow' : 'In ' + event.daysUntil + ' days'} · {shortDate.format(Date.parse(event.date))}</small>
          <strong>{event.title}</strong></span>
        </Link>)}</div>}
  </aside>;
}
