'use client';

import { useEffect, useRef, useState } from 'react';
import { calendarTypes, categoryLabel, monthCells } from '../../lib/study-calendar.js';
import { dayObservances, observanceKinds } from '../../lib/calendar-observances.js';
import styles from './study-calendar.module.css';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthName = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const instant = date => new Date(date + 'T00:00:00Z');
const blank = date => ({ id: null, date, type: 'exam', title: '', customLabel: '', version: null });

async function request(url, options) {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Calendar unavailable.');
  return data;
}

export default function StudyCalendar({ today, initialDate = today }) {
  const [year, setYear] = useState(Number(initialDate.slice(0, 4)));
  const [selected, setSelected] = useState(initialDate);
  const [form, setForm] = useState(blank(initialDate));
  const [snapshot, setSnapshot] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const scroller = useRef(null);
  useEffect(() => {
    const viewport = scroller.current;
    const day = viewport?.querySelector('[aria-pressed="true"]');
    if (!day) return;
    const left = day.getBoundingClientRect().left - viewport.getBoundingClientRect().left;
    if (left < 48 || left + day.offsetWidth > viewport.clientWidth)
      viewport.scrollLeft += left - viewport.clientWidth / 2;
  }, [selected]);
  useEffect(() => {
    const controller = new AbortController();
    const reload = () => setRefresh(value => value + 1);
    window.addEventListener('focus', reload);
    request('/api/calendar?year=' + year, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setSnapshot({ ...data, year }); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => { controller.abort(); window.removeEventListener('focus', reload); };
  }, [year, refresh]);

  const loaded = snapshot?.year === year;
  const events = loaded ? snapshot.events : [];
  const days = new Set(loaded ? snapshot.days : []);
  const byDay = new Map();
  for (const event of events) {
    if (!byDay.has(event.date)) byDay.set(event.date, []);
    byDay.get(event.date).push(event);
  }
  function choose(date) {
    setSelected(date); setYear(Number(date.slice(0, 4))); setForm(blank(date)); setError('');
  }
  async function mutate(method, payload) {
    setBusy(true); setError('');
    try {
      await request('/api/calendar', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      choose(payload.date);
      setRefresh(value => value + 1);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  function submit(e) {
    e.preventDefault();
    const id = form.id || crypto.randomUUID();
    setForm({ ...form, id });
    void mutate(form.version ? 'PUT' : 'POST', { ...form, id });
  }
  return <section className={styles.calendar}>
    <header className={styles.header}><h1>Study Calendar</h1><div className={styles.controls}>
      <button disabled={busy || year <= 2000} aria-label="Previous year" onClick={() => choose((year - 1) + '-01-01')}>←</button>
      <strong>{year}</strong><button disabled={busy || year >= 2099} aria-label="Next year" onClick={() => choose((year + 1) + '-01-01')}>→</button>
      <button disabled={busy} onClick={() => choose(today)}>Today</button>
    </div></header>
    <div className={styles.legend}>{Object.entries({ saved: 'Notes saved', ...observanceKinds, ...calendarTypes }).map(([type, label]) =>
      <span key={type}><i className={styles[type]} />{label}</span>)}</div>
    <div ref={scroller} className={styles.scroll}><div className={styles.grid}>
      {weekdays.map((day, i) => <span className={styles.weekday} key={day} style={{gridRow: i + 2, gridColumn: 1}}>{day}</span>)}
      {Array.from({ length: 12 }, (_, month) => {
        const cells = monthCells(year, month);
        return <div className={styles.monthGroup} key={month} style={{ gridColumn: month + 2,
          gridTemplateColumns: 'repeat(' + Math.ceil(cells.length / 7) + ', 2.15em)' }}>
          <strong className={styles.month}>{monthName.format(Date.UTC(year, month, 1))}</strong>
          {cells.map((date, i) => {
            if (!date) return null;
            const time = instant(date), d = time.getUTCDate(), col = Math.floor(i / 7) + 1;
            const deadlines = byDay.get(date) || [];
            const types = [...new Set(deadlines.map(event => event.type))];
            const observances = dayObservances(date);
            const detail = [fullDate.format(time), ...(days.has(date) ? ['Notes saved'] : []),
              ...observances.map(item => item.name),
              ...deadlines.map(event => categoryLabel(event) + ' · ' + event.title)].join('\n');
            return <button key={date} type="button" disabled={busy} aria-label={detail} title={detail} aria-pressed={date === selected}
                aria-current={date === today ? 'date' : undefined}
                className={[styles.cell, styles[observances[0]?.kind], days.has(date) && styles.activeDay].filter(Boolean).join(' ')}
                style={{gridColumn: col, gridRow: (i % 7) + 2}} onClick={() => choose(date)}>
                {d}<span className={styles.dots}>{types.map(type => <i key={type} className={styles[type]} />)}</span>
              </button>;
          })}
        </div>;
      })}
    </div></div>
    <p className={styles.hint}>Study days use India time. Holiday dates follow the 2026–2027 central government calendar for Delhi/New Delhi. Hover over a date for details or select it to plan.</p>
    {error && <p role="alert">{error} <button onClick={() => { setError(''); setRefresh(v => v + 1); }}>Refresh</button></p>}
    {!loaded && !error && <p role="status">Loading your calendar…</p>}
    <div className={styles.panels}><section><h2>{fullDate.format(instant(selected))}</h2>
      {dayObservances(selected).map(item => <p key={item.name}>{item.kind === 'sunday' ? item.name : observanceKinds[item.kind] + ' · ' + item.name}</p>)}
      {days.has(selected) && <p>● Notes saved</p>}
      {loaded && !byDay.has(selected) && <p>No reminders for this day.</p>}
      {(byDay.get(selected) || []).map(event => <div className={styles.item} key={event._id}>
        <div><small>{categoryLabel(event)}</small><strong>{event.title}</strong></div>
        <button disabled={busy} onClick={() => setForm({ ...event, id: event._id })}>Edit</button>
        <button disabled={busy} onClick={() => { if (window.confirm('Delete “' + event.title + '”?')) void mutate('DELETE', { ...event, id: event._id }); }}>Delete</button>
      </div>)}
      <form onSubmit={submit}><h3>{form.version ? 'Edit reminder' : 'Add reminder'}</h3>
        <label>Title<input required maxLength={160} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
        <label>Category<select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
          {Object.entries(calendarTypes).map(([type, label]) => <option key={type} value={type}>{label}</option>)}</select></label>
        {form.type === 'custom' && <label>Category name<input required maxLength={60} value={form.customLabel || ''}
          placeholder="e.g. Lab practical" onChange={e => setForm({ ...form, customLabel: e.target.value })}/></label>}
        <label>Date<input required type="date" min="2000-01-01" max="2099-12-31" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })}/></label>
        <button disabled={busy || !loaded}>{busy ? 'Saving…' : form.version ? 'Save changes' : 'Add reminder'}</button>
        {form.version && <button type="button" disabled={busy} onClick={() => setForm(blank(selected))}>Cancel</button>}
      </form></section>
      <section><h2>Upcoming in {year}</h2>
        {loaded && !events.some(e => e.date >= today) && <p>No upcoming reminders this year.</p>}
        {events.filter(e => e.date >= today).map(e => <button className={styles.agenda} disabled={busy} key={e._id} onClick={() => choose(e.date)}>
          <i className={styles[e.type]} /><span><small>{e.date} · {categoryLabel(e)}</small><strong>{e.title}</strong></span></button>)}
      </section></div>
  </section>;
}
