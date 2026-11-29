export const siteName = 'OgeNotes';
export const siteTitle = "OgeNotes — Notes, Knowledge & Learning Workspace";
export const siteDescription = "Organize notes, save links, manage YouTube learning tracks and track study time with OgeNotes, your personal knowledge and learning workspace.";
export const siteKeywords = ['OgeNotes', 'Oge Notes', 'note taking app', 'personal knowledge management', 'study planner', 'learning tracker', 'YouTube playlist tracker', 'study timer', 'bookmark manager', 'quick notes', 'GitHub notes', 'browser extension', 'spaced repetition'];

export function publicSiteOrigin(value = process.env.OGE_PUBLIC_SITE_URL) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
        url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname === '127.0.0.1' || url.hostname === '[::1]') return null;
    return url.origin;
  } catch { return null; }
}

export function siteMetadata(origin = publicSiteOrigin()) {
  return {
    title: { default: siteTitle, template: '%s | OgeNotes' },
    description: siteDescription,
    applicationName: siteName,
    icons: { icon: [{ url: '/oge-favicon.png', type: 'image/png' }], apple: [{ url: '/oge-apple-touch-icon.png', type: 'image/png' }] },
    manifest: '/manifest.webmanifest',
    appleWebApp: { capable: true, title: siteName, statusBarStyle: 'default' },
    keywords: siteKeywords,
    robots: { index: false, follow: false },
    ...(origin ? { metadataBase: new URL(origin) } : {}),
    openGraph: { type: 'website', siteName, title: siteTitle, description: siteDescription, locale: 'en_US' },
    twitter: { card: 'summary', title: siteTitle, description: siteDescription },
  };
}

export function publicEntryMetadata(origin = publicSiteOrigin()) {
  return {
    title: { absolute: siteTitle },
    description: siteDescription,
    robots: { index: true, follow: true },
    ...(origin ? { alternates: { canonical: origin + '/register' } } : {}),
    openGraph: { type: 'website', siteName, title: siteTitle, description: siteDescription, locale: 'en_US',
      ...(origin ? { url: origin + '/register', images: [{ url: origin + '/oge-social-sharing.png', alt: 'Oge logo on a cream background' }] } : {}) },
    twitter: { card: origin ? 'summary_large_image' : 'summary', title: siteTitle, description: siteDescription,
      ...(origin ? { images: [origin + '/oge-social-sharing.png'] } : {}) },
  };
}
