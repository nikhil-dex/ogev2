import { headers } from 'next/headers';
import './globals.css';
import '../public/style.css';
import '../public/extra.css';
import '../public/news.css';
import { Analytics } from "@vercel/analytics/next"

import SessionCacheLifecycle from './components/session-cache-lifecycle.js';
import NavigationProgress from './components/navigation-progress.js';
import MobileNavigation from './components/mobile-navigation.js';
import WorkspaceActivityTracker from './components/workspace-activity-tracker.js';
import { siteMetadata } from '../lib/site-metadata.js';

export const metadata = siteMetadata();

export default async function RootLayout({ children }) {
  // Dynamic rendering allows each response to use its own nonce.
  const nonce = (await headers()).get('x-nonce') || undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: "try { const theme = localStorage.getItem('theme'); document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark'; } catch { document.documentElement.dataset.theme = 'dark'; }" }} />
      </head>
      <body><SessionCacheLifecycle /><WorkspaceActivityTracker /><NavigationProgress /><Analytics/>{children}<MobileNavigation /></body>
    </html>
  );
}
