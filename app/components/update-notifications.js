'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { workspaceAnnouncements } from './workspace-announcements.js';
import styles from './update-notifications.module.css';

const storageKey = 'oge:read-announcements';
const changeEvent = 'oge-announcements-read';
const empty = '[]';
let inMemory = null;

function readSnapshot() {
  if (inMemory !== null) return inMemory;
  try {
    return window.localStorage.getItem(storageKey) ?? empty;
  } catch {
    return empty;
  }
}

function subscribe(update) {
  const onStorage = (event) => {
    if (event.key === storageKey || event.key === null) update();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(changeEvent, update);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(changeEvent, update);
  };
}

function hasUnread(snapshot) {
  try {
    const ids = JSON.parse(snapshot);
    return workspaceAnnouncements.some(({ id }) => !Array.isArray(ids) || !ids.includes(id));
  } catch {
    return workspaceAnnouncements.length > 0;
  }
}

function markRead() {
  const snapshot = JSON.stringify(workspaceAnnouncements.map(({ id }) => id));
  try {
    window.localStorage.setItem(storageKey, snapshot);
    inMemory = null;
  } catch {
    inMemory = snapshot;
  }
  window.dispatchEvent(new Event(changeEvent));
}

export default function UpdateNotifications() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef(null);
  const trigger = useRef(null);
  const unread = hasUnread(useSyncExternalStore(subscribe, readSnapshot, () => empty));

  function closeAndFocus() {
    setOpen(false);
    trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function onOutsidePointer(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    function onEscape(event) {
      if (event.key === 'Escape') closeAndFocus();
    }
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      document.removeEventListener('keydown', onEscape);
    };
  }, [open]);

  return (
    <div className={styles.root} ref={root}>
      <button className={styles.trigger} type="button" ref={trigger}
        aria-label={unread ? 'Notifications, unread updates' : 'Notifications'}
        aria-expanded={open} aria-controls={id}
        onClick={() => {
          if (!open && unread) markRead();
          setOpen(!open);
        }}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        {unread && <span className={styles.dot} aria-hidden="true" />}
      </button>
      <section id={id} className={styles.panel} aria-labelledby={id + '-heading'} hidden={!open}>
        <div className={styles.heading}>
          <h2 id={id + '-heading'}>Notifications</h2>
          <button className={styles.close} type="button" aria-label="Close notifications" onClick={closeAndFocus}>×</button>
        </div>
        {workspaceAnnouncements.length ? (
          <ul className={styles.list}>
            {workspaceAnnouncements.map(({ id, title, version, description, href, action, download }) => (
              <li className={styles.item} key={id}>
                <h3>{title}</h3>
                {version && <p className={styles.version}>Version {version}</p>}
                <p className={styles.description}>{description}</p>
                {href && (download
                  ? <a className={styles.action} href={href} download>{action} <span aria-hidden="true">↓</span></a>
                  : <Link className={styles.action} href={href} onClick={() => setOpen(false)}>{action} <span aria-hidden="true">↗</span></Link>)}
              </li>
            ))}
          </ul>
        ) : <p className={styles.empty}>No updates yet.</p>}
      </section>
    </div>
  );
}
