import Link from 'next/link';
import { Suspense } from 'react';
import { calendarWidget } from '../lib/calendar-widget.js';
import { ownerMutationFilter } from '../lib/active-owner-mutation.js';
import SiteFooter from './components/site-footer';
import { auth } from '../auth.js';
import { hasActiveExtensionToken } from '../lib/extension-token.js';
import { getDatabase } from '../lib/mongodb.js';
import { redirect } from 'next/navigation';
import ThemeToggle from './components/theme-toggle';
import SiteNavbar from './components/site-navbar';
import CalendarStrip from './components/calendar-strip';
import HomeNewsFeed from './components/home-news-feed';
import EnglishWordExplainer from './components/english-word-explainer';
import HomeDashboard from './components/home-dashboard';
import QuickNotesPanel from './components/quick-notes-panel';
import { githubVaultFilesEnabled } from '../lib/oge-vault-media-validation.js';
import { parseHomeModules, homeModuleVisible, homeModuleIdForHref } from '../lib/home-modules.js';
import { optionalFeatureEnabled } from '../lib/optional-features.js';
import { vaultNotesAvailable, vaultCaptureAvailable } from '../lib/oge-vault-workspace-routing.js';

const modules = [
  { number: '01', group: 'LEARN', title: 'Notes', description: 'Organize ideas, study material, and everything worth keeping.', href: '/notes', icon: '▤', featured: true },
  { number: '02', group: 'COLLECT', title: 'Saved Links', description: 'Keep useful websites, tools, and references close.', href: '/saved-links', icon: '↗' },
  { number: '03', group: 'CAPTURE', title: 'Browser Extension', description: 'Capture notes, save pages, and track your learning as you browse.', href: '/extension', icon: '⬡' },
  { number: '04', group: 'HISTORY', title: 'Revision History', description: 'Return to recent study activity and previous revisions.', href: '/revision-history', icon: '◷' },
  { number: '05', group: 'REVIEW', title: 'Revision', description: 'Focus on recall and revisit what you have learned.', href: '/revision', icon: '↻' },
];

export const dynamic = 'force-dynamic';

async function HomeCalendar({ db, ownerId, saveDays }) {
  let data = null;
  try { data = await calendarWidget(db, ownerId, saveDays); }
  catch (error) { console.error('Home calendar unavailable:', error?.name); }
  return <CalendarStrip data={data} />;
}

export default async function HomePage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/register');
  const db = await getDatabase();
  const account = await db.collection('users').findOne(ownerMutationFilter(session.user.id, { sessionVersion: session.user.sessionVersion }), { projection: { onboardingComplete: 1, vault: 1, notesStorage: 1, homeModules: 1, calendarSaveDays: 1, optionalFeatures: 1, extensionTokenHash: 1, extensionTokenExpiresAt: 1 } });
  if (!account?.onboardingComplete) redirect('/onboarding');
  // Once GitHub Notes is enabled for a connected owner, the main Notes card
  // should open the actual GitHub-backed editor, not the older MongoDB UI.
  const vaultNotesReady = vaultNotesAvailable(account);
  const notesHref = account.notesStorage === 'github'
    ? (vaultNotesReady ? '/vault/notes' : '/vault?setup=onboarding')
    : account.notesStorage === 'mongodb' ? '/notes'
      : vaultNotesReady ? '/vault/notes' : '/notes';
  const captureReady = vaultCaptureAvailable(account);
  const homeModules = parseHomeModules(account.homeModules);
  // A valid account token is not proof that the extension is installed in this browser.
  const extensionAuthorized = hasActiveExtensionToken(account);
  const showNews = optionalFeatureEnabled(account.optionalFeatures, 'news');
  const showDictionary = optionalFeatureEnabled(account.optionalFeatures, 'dictionary');
  // Home's Quick Notes widget must share the signed user's selected storage.
  // A temporarily disconnected GitHub Vault is NOT permission to write to
  // the legacy MongoDB Quick Notes collection.
  // Never render a GitHub inbox that its API would reject, and never
  // silently route a GitHub owner to MongoDB when capture is unavailable.
  const showQuickNotes = captureReady || account.notesStorage === 'mongodb' ||
    (!account.notesStorage && !githubVaultFilesEnabled(account));
  const quickNotesApi = captureReady ? '/api/vault/quick-notes' : '/api/quick-notes';
  const filesReady = githubVaultFilesEnabled(account);
  // GitHub Vault does not use the legacy MongoDB revision queue or history pages.
  // Per-note GitHub history is accessible within Vault Notes instead.
  const visibleModules = [
    { number: '11', group: 'PLAN', title: 'Study Calendar', description: 'See your study days, exams and upcoming deadlines.', href: '/calendar', icon: '▦' },
    ...(account.notesStorage === 'github' && filesReady ? [{
      number: '00', group: 'PERSONAL', title: 'Custom Pages',
      description: 'Open HTML pages, PDFs and images from your own private GitHub Vault.',
      href: '/customs', icon: '▧',
    }] : []),
    ...modules.filter((item) => account.notesStorage !== 'github' ||
      (item.href !== '/revision' && item.href !== '/revision-history')),
    ...(account.notesStorage === 'github' && vaultNotesReady ? [{
      number: '08', group: 'REVIEW', title: 'Revision',
      description: 'Practice committed GitHub Notes with spaced-repetition due dates.',
      href: '/vault/study', icon: '↻',
    }] : []),
    ...(account.notesStorage === 'github' && vaultNotesReady ? [{
      number: '10', group: 'HISTORY', title: 'Note History',
      description: 'Compare past versions of your notes and restore an earlier version.',
      href: '/vault/history', icon: '◷',
    }] : []),
    ...(account.notesStorage === 'github' && filesReady ? [{
      number: '09', group: 'RECOVER', title: 'Backup & Recovery',
      description: 'Download a backup of your files and notes, and find recovery options.',
      href: '/vault/backup', icon: '▣',
    }] : []),
    ...(filesReady ? [{
      number: '06', group: 'COLLECT', title: 'My Files',
      description: 'Store documents, code, media and other files in your private GitHub Vault.',
      href: '/files', icon: '▣',
    }] : []),
    ...(process.env.OGE_LEARNING_TRACKS_PREVIEW === 'true' ? [{
      number: String(6 + Number(filesReady)).padStart(2, '0'), group: 'LEARN',
      title: 'Learning Tracks', description: 'Turn video playlists into daily learning goals.',
      href: '/learning-tracks', icon: '▷',
    }] : []),
  ].filter((module) => {
    const id = homeModuleIdForHref(module.href);
    return id === null || homeModuleVisible(homeModules, id);
  });

  return (
    <main className={`shell hub-shell oge-shell${!showNews && !showDictionary ? ' oge-home-no-extras' : ''}`}>
      <SiteNavbar notesHref={notesHref} showNews={showNews} actions={<><Link className="oge-signin" href="/settings">Settings <span aria-hidden="true">↗</span></Link><ThemeToggle /></>} />

      {homeModuleVisible(homeModules, 'calendar') && <Suspense fallback={<CalendarStrip loading />}>
        <HomeCalendar db={db} ownerId={session.user.id} saveDays={account.calendarSaveDays} />
      </Suspense>}
      {showNews && <HomeNewsFeed />}

      {showDictionary && <EnglishWordExplainer />}

      {(homeModules === null || ['notes', 'links', 'quick-notes', 'extension'].some((id) => homeModuleVisible(homeModules, id))) &&
        <HomeDashboard vaultMode={account.notesStorage === 'github' || (account.notesStorage !== 'mongodb' && filesReady)} notesHref={notesHref} quickNotesApi={quickNotesApi} quickNotesAvailable={showQuickNotes && homeModuleVisible(homeModules, 'quick-notes')} homeModules={homeModules} />}

      {homeModuleVisible(homeModules, 'airnotes') && <section className="quick-notes-section oge-airnotes-preview" aria-labelledby="airnotes-heading">
        <div className="quick-notes-heading-row">
          <div>
            <p className="eyebrow">PERSONAL KNOWLEDGE SPACE</p>
            <h2 id="airnotes-heading">Air<span>Notes.</span></h2>
            <p className="quick-notes-lead">A focused space for capturing ideas, keeping references, and developing thoughts.</p>
          </div>
          <Link className="quick-note-add-button" href="/airnotes">Open AirNotes <span aria-hidden="true">→</span></Link>
        </div>
        <Link className="hub-card oge-airnotes-card" href="/airnotes">
          <span className="hub-card-icon" aria-hidden="true">⌁</span>
          <span className="hub-card-kicker">02 · CAPTURE</span>
          <h2>Your ideas, in one place <span aria-hidden="true">↗</span></h2>
          <p>Keep longer thoughts and working drafts separate from quick, temporary notes.</p>
          <span className="hub-card-link">Go to AirNotes <span aria-hidden="true">→</span></span>
        </Link>
      </section>}

      <section className="oge-module-section" aria-labelledby="modules-title">
        <div className="oge-section-heading">
          <div><span className="oge-section-kicker">YOUR TOOLKIT</span><h2 id="modules-title">Everything in its place.</h2></div>
          <span className="oge-count">{String(visibleModules.length).padStart(2, "0")} MODULES · <Link href="/settings#homepage-modules">Customize</Link></span>
        </div>
        <div className="hub-grid oge-module-grid">
          {visibleModules.map((item) => (
            <Link key={item.href} className={item.featured ? 'hub-card oge-module-card hub-card-featured' : item.href === '/extension' ? 'hub-card oge-module-card oge-home-extension-card' : 'hub-card oge-module-card'} href={item.href === '/notes' ? notesHref : item.href}>
              <div className="oge-module-card-top"><span className="oge-module-icon" aria-hidden="true">{item.icon}</span><span className="hub-card-kicker">{item.number} · {item.group}</span></div>
              <h3>{item.title} <span aria-hidden="true">↗</span></h3>
              <p>{item.description}</p>
              {item.href === '/extension' && <span className="oge-extension-home-state"><span className={extensionAuthorized ? 'oge-extension-state-dot active' : 'oge-extension-state-dot'} aria-hidden="true" />{extensionAuthorized ? 'Account authorized' : 'Sign in to connect'}</span>}
              <span className="hub-card-link">{item.href === '/extension' ? (extensionAuthorized ? 'Manage extension' : 'Set up extension') : 'Open ' + item.title} <span aria-hidden="true">→</span></span>
            </Link>
          ))}
        </div>
      </section>

      {showQuickNotes && homeModuleVisible(homeModules, 'quick-notes') && <section className="oge-quick-notes-bottom" aria-label="Quick Notes">
        <QuickNotesPanel apiPath={quickNotesApi} />
      </section>}

      <SiteFooter><Link href="/settings">Settings</Link></SiteFooter>
    </main>
  );
}
