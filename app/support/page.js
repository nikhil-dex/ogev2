import Link from 'next/link';
import LegalLayout from '../components/legal-layout';

export const metadata = { title: 'Support', description: 'Get help with Oge, OgeFloat, ogenotes and account or privacy requests.', robots: { index: true, follow: true } };

export default function SupportPage() {
  const configured = process.env.OGE_SUPPORT_EMAIL?.trim();
  const email = configured && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(configured) ? configured : null;
  return (
    <LegalLayout title="Support" updatedAt="30 November 2026" intro="Need help with Oge, OgeFloat or ogenotes? Find the right place to get assistance.">
      <section><h2>ogenotes in ChatGPT</h2><p>For the supported features and current availability, visit <Link href="/ogenotes">ogenotes — developed by Nikhil</Link>. Manage or revoke its account access in <Link href="/chatgpt">ChatGPT connection settings</Link>. If a note change reports an uncertain result, read the current note before requesting the change again.</p></section>
      <section><h2>Report a bug or request a feature</h2><p>Use the public GitHub issue tracker for non-sensitive reports. Include the affected module, browser, steps to reproduce and a redacted error message.</p><a className="oge-legal-action" href="https://github.com/nikhil-dex/ogev2/issues">Open GitHub issues ↗</a></section>
      <section><h2>Account and privacy requests</h2><p>For access, correction, account deletion or security concerns, use a private contact channel. Do not post account identifiers, private notes, credentials or screenshots containing personal data in public issues.</p>{email ? <p>Contact the maintainer at <a href={'mailto:' + email}>{email}</a>. Identity verification may be needed before account changes can be made.</p> : <p>A dedicated private support email has not been configured yet. Use account controls in Settings where available. For other requests, ask the maintainer for a private contact channel in a public issue without including personal details.</p>}</section>
      <section><h2>Manage your workspace</h2><p><Link href="/settings">Settings</Link> for profile, preferences and available account controls; <Link href="/extension">Browser Extension</Link> to manage or revoke OgeFloat authorization; <Link href="/vault/backup">Backup &amp; Recovery</Link> for connected Vault recovery. These workspace pages require sign-in and may depend on enabled features.</p></section>
      <section><h2>Legal information</h2><p>Read the <Link href="/privacy">Privacy Policy</Link> and <Link href="/terms">Terms of Use</Link>.</p></section>
    </LegalLayout>
  );
}
