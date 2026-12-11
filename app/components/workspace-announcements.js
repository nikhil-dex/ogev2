import { version } from '../../extension/manifest.json';

const releaseDetails = {
  '0.2.8': 'See the timer on the floating clock and add a photo placeholder or image link from the note editor.',
};

// Add workspace announcements here with a stable, unique ID, newest first.
export const workspaceAnnouncements = [
  {
    id: 'ogefloat-' + version,
    title: 'OgeFloat update available',
    version,
    description: releaseDetails[version] ?? 'A new version of the OgeFloat browser extension is available.',
    href: '/downloads/ogefloat.zip',
    action: 'Download update',
    download: true,
  },
];
