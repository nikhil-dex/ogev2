import Link from 'next/link';
import LegalLayout from '../components/legal-layout';
import { publicSiteOrigin } from '../../lib/site-metadata';

const origin = publicSiteOrigin();
export const metadata = {
  title: { absolute: 'ogenotes — Developed by Nikhil' },
  description: 'Read and manage your Oge subjects and Markdown notes from ChatGPT. Developed by Nikhil.',
  robots: { index: true, follow: true },
  ...(origin ? { alternates: { canonical: origin + '/ogenotes' } } : {}),
};

export default function OgenotesPage() {
  return (
    <LegalLayout title="ogenotes" kicker="DEVELOPED BY NIKHIL" updatedAt={null}
      intro="Bring your Oge notes into your ChatGPT conversations. Read what you have saved, create Markdown notes, and make the changes you request.">
      <section>
        <h2>Your subjects and notes, connected</h2>
        <p>ogenotes connects ChatGPT to the Oge account you authorize. It lists your existing subjects, shows note titles, reads selected notes, and creates, updates or deletes notes when you request those actions.</p>
        <p>Markdown, Unicode text and tags are supported. Note updates check the current revision, and deletion requests require confirmation.</p>
      </section>
      <section>
        <h2>Try a conversation</h2>
        <ul>
          <li>“Show my Oge subjects.”</li>
          <li>“Read my note about today’s topic and summarize it.”</li>
          <li>“Save these study notes in an existing subject.”</li>
        </ul>
        <p>Choose a subject when more than one could match, and review the intended changes before editing or deleting a note.</p>
      </section>
      <section>
        <h2>Keep control of your account</h2>
        <p>You approve read and write permissions during connection. Access expires after 24 hours and can be revoked in <Link href="/chatgpt">ChatGPT connection settings</Link>. Revoking access does not remove notes you saved or conversations you already had.</p>
        <p>ogenotes uses the storage selected in Oge: MongoDB or your connected private GitHub Vault. It does not switch storage for you. Notes and subjects stay scoped to the authorized account.</p>
      </section>
      <section>
        <h2>What it supports today</h2>
        <p>ogenotes manages notes inside existing subjects. With a connected GitHub Vault and separate subject-write permission, it can also create subjects. On enabled deployments, you can separately authorize and confirm removal of an empty Vault subject. Restore it from the Vault recovery page. Configure storage and manage account settings in Oge. Sending email, attaching files, browsing arbitrary websites and managing other people’s workspaces are outside this plugin’s tools.</p>
        <p>ogenotes is free to use, with no paid access, purchases or subscriptions. Public availability is planned for all countries supported by ChatGPT.</p>
        <p>The plugin is currently in private testing. Its public directory release is being prepared.</p>
        <Link className="oge-legal-action" href="/register">Open your Oge workspace ↗</Link>
      </section>
      <section>
        <h2>Help and data practices</h2>
        <p>Developed by Nikhil. Visit <Link href="/support">Support</Link> for help, including a private contact for account and privacy requests. Read the <Link href="/privacy">Privacy Policy</Link> and <Link href="/terms">Terms of Use</Link> before connecting.</p>
      </section>
    </LegalLayout>
  );
}
