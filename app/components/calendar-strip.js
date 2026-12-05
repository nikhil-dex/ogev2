'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { calendarTypes } from '../../lib/study-calendar.js';
import colors from '../calendar/study-calendar.module.css';
import styles from './calendar-strip.module.css';

const monthName = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function CalendarStrip() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let controller, timer;
    async function refresh() {
      controller?.abort();
      clearTimeout(timer);
      const current = controller = new AbortController();
      try {
        const response = await fetch('/api/calendar/widget', { cache: 'no-store', signal: current.signal });
        if (!response.ok) throw new Error();
        const widget = await response.json();
        if (current.signal.aborted) return;
        setData(widget);
        setError(false);
        if (widget.enabled) timer = setTimeout(refresh, Math.max(1000, Date.parse(widget.nextMidnight) - Date.now()));
      } catch {
        if (!current.signal.aborted) { setData(null); setError(true); }
      }
    }
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { controller?.abort(); clearTimeout(timer); window.removeEventListener('focus', refresh); };
  }, []);
  if (data?.enabled === false) return null;
  return <aside className={styles.strip} aria-label="Study calendar reminders">
    <Link href="/calendar" className={styles.name}>Study Calendar ↗</Link>
    {data && <Link href="/calendar" aria-label="Open activity calendar" className={styles.months}>
      {data.months.map(month => <span className={styles.month} key={month.month}>
        <strong>{monthName.format(Date.parse(month.month + '-01'))}</strong>
        <span className={styles.grid}>{month.days.map((day, i) =>
          <span key={day.date} title={[day.date, ...(day.saved ? ['Notes saved'] : []), ...day.types.map(type => calendarTypes[type])].join(' · ')}
            className={[styles.cell, day.saved ? colors.saved : colors[day.types[0]] || styles.empty, day.date === data.today ? styles.today : ''].filter(Boolean).join(' ')}
            style={{ gridRow: (month.mondayOffset + i) % 7 + 1, gridColumn: Math.floor((month.mondayOffset + i) / 7) + 1 }}>
            {day.saved && day.types.length > 0 && <i className={colors[day.types[0]]} />}
          </span>)}</span>
      </span>)}
    </Link>}
    {error ? <span>Reminders unavailable. <Link href="/calendar">Open calendar</Link></span>
      : !data ? <span role="status">Loading reminders…</span>
      : data.upcoming.length === 0 ? <span>No upcoming reminders</span>
      : <div className={styles.events}>{data.upcoming.map(event =>
        <Link className={styles.event} key={event.id} href={event.href} title={event.category + ' · ' + event.title + ' · ' + event.date}>
          <i className={colors[event.type]} /><span><small>{event.daysUntil === 0 ? 'Today' : event.daysUntil === 1 ? 'Tomorrow' : 'In ' + event.daysUntil + ' days'} · {shortDate.format(Date.parse(event.date))}</small>
          <strong>{event.title}</strong></span>
        </Link>)}</div>}
  </aside>;
}
