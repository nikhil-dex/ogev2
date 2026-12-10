import Link from 'next/link';
import SiteFooter from '../components/site-footer';
import ThemeToggle from '../components/theme-toggle';
import UpdateNotifications from '../components/update-notifications.js';
import styles from './tutorial.module.css';

export const metadata = {
  title: 'Tutorial',
  description: 'Get started with Oge Notes, OgeFloat, Learning Tracks, Revision & Study, and Study Calendar.',
};

const guides = [
  {
    id: 'notes',
    title: 'Notes',
    description: 'Keep one subject per course so you can find what you learned later.',
    steps: [
      <>For GitHub-backed Notes, open <Link href="/vault" prefetch={false}>GitHub Vault</Link> and connect your GitHub account. Oge creates a private repository for your notes.</>,
      <>Open <strong>Notes</strong>, select <strong>Add subject</strong>, and give it a name such as Geography.</>,
      <>Choose the subject and select <strong>Add a note</strong>. Give it a title you can revise from later, such as “Why do we have seasons?” Add the explanation and save.</>,
    ],
    href: '/notes',
    action: 'Open Notes',
  },
  {
    id: 'ogefloat',
    title: 'OgeFloat',
    description: 'Capture a takeaway or keep a timer in view while you study on the web.',
    steps: [
      <>Download and extract the ZIP. In <code>chrome://extensions</code>, turn on <strong>Developer mode</strong>, choose <strong>Load unpacked</strong>, and select the extracted folder that contains <code>manifest.json</code>.</>,
      <>Open OgeFloat from Chrome’s toolbar, select <strong>Account → Sign in to Oge</strong>, then refresh your study tab.</>,
      <>Open the floating <strong>O</strong>. Choose a subject and an existing note to append to it. Use <strong>＋</strong> for a photo placeholder or direct image link. Open a saved Vault note on mobile to fill in a photo placeholder.</>,
      <>To study with a timer, start it from the clock button and close the panel. The floating clock keeps showing the time.</>,
    ],
    href: '/downloads/ogefloat.zip',
    action: 'Download OgeFloat',
    download: true,
    note: <>Already installed? Extract the latest ZIP into your existing extension folder, then click <strong>Reload</strong> on the OgeFloat card in Chrome’s extension manager.</>,
  },
  {
    id: 'learning-tracks',
    title: 'Learning Tracks',
    description: 'Turn a YouTube playlist into a daily plan you can pick up again tomorrow.',
    steps: [
      <>Under <strong>New track</strong>, name the course and paste its YouTube playlist URL.</>,
      <>Set <strong>Videos per day</strong>. Choose a <strong>Notes subject</strong> if you want to keep lesson notes together, then select <strong>Add learning track</strong>.</>,
      <>Use <strong>Watch next lesson</strong> when you sit down to study. Mark each lesson complete after watching it.</>,
    ],
    href: '/learning-tracks',
    action: 'Open Learning Tracks',
  },
  {
    id: 'revision',
    title: 'Revision & Study',
    description: 'Test your memory with the notes you’ve saved to GitHub Vault.',
    steps: [
      <>Open <strong>Revision &amp; Study</strong>, set <strong>Today’s revision goal</strong>, and choose a subject.</>,
      <>Choose <strong>Review Due</strong> for scheduled reviews or <strong>Study All</strong> to work through the loaded notes.</>,
      <>Try answering from memory before selecting <strong>Reveal answer</strong>. Choose a rating to record the review.</>,
    ],
    href: '/vault/study',
    action: 'Open Revision & Study',
  },
  {
    id: 'calendar',
    title: 'Study Calendar',
    description: 'Keep exams, interviews, and study plans in one place, and see the days you saved notes.',
    steps: [
      <>Choose a date in <strong>Study Calendar</strong>. Use <strong>Today</strong> to return to the current day.</>,
      <>Under <strong>Add reminder</strong>, enter a title like “Practice vocabulary,” choose <strong>Study plan</strong> or another category, check the date, and select <strong>Add reminder</strong>.</>,
      <>Check <strong>Upcoming</strong> for what’s next. Select an entry to jump to its date, then choose <strong>Edit</strong> if your plans change.</>,
    ],
    href: '/calendar',
    action: 'Open Study Calendar',
  },
];

export default function TutorialPage() {
  return (
    <main className={`shell oge-shell ${styles.page}`}>
      <header className="oge-legal-header">
        <Link className="oge-brand" href="/" prefetch={false} aria-label="Oge home">
          <span className="oge-brand-mark oge-artwork-mark" aria-hidden="true" />
          <span>Oge</span>
        </Link>
        <div className="oge-legal-header-actions">
          <Link href="/register" prefetch={false}>Open Oge <span aria-hidden="true">↗</span></Link>
          <ThemeToggle />
          <UpdateNotifications />
        </div>
      </header>

      <section className={styles.hero} aria-labelledby="tutorial-title">
        <h1 id="tutorial-title">Oge tutorial</h1>
        <p>Save your first note, plan your study time, and review what you’ve learned.</p>
      </section>

      <div className={styles.layout}>
        <nav className={styles.contents} aria-label="On this page">
          <p>On this page</p>
          {guides.map(({ id, title }) => <a key={id} href={`#${id}`}>{title}</a>)}
        </nav>
        <div className={styles.guides}>
          {guides.map(({ id, title, description, steps, href, action, download, note }) => (
            <section key={id} id={id} className={styles.guide} aria-labelledby={`${id}-title`}>
              <h2 id={`${id}-title`}>{title}</h2>
              <p className={styles.description}>{description}</p>
              <ol className={styles.steps}>
                {steps.map((step, index) => <li key={index}>{step}</li>)}
              </ol>
              {note && <p className={styles.note}>{note}</p>}
              {download
                ? <a className="oge-primary-link" href={href} download>{action} <span aria-hidden="true">↓</span></a>
                : <Link className="oge-primary-link" href={href} prefetch={false}>{action} <span aria-hidden="true">↗</span></Link>}
            </section>
          ))}
        </div>
      </div>
      <SiteFooter compact />
    </main>
  );
}
