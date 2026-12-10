# Oge

**A personal study and knowledge workspace.** Capture ideas, organize notes, collect resources and turn learning into a daily habit.

[Open Oge](https://oge.noyau.in) · [OgeFloat browser extension](#ogefloat--browser-extension) · [Development](#local-development)

## Your workspace

| Module | What it does |
| --- | --- |
| Notes | Organize study material by subject, tag, pin and revisit notes. |
| Quick Notes | Capture short notes from OgeFloat without interrupting your browsing. |
| AirNotes | Keep personal writing and longer ideas in a separate space. |
| Saved Links | Collect useful websites and references. |
| Learning Tracks | Turn YouTube playlists into daily study targets, track progress and link lesson notes. |
| Revision & History | Review your learning and revisit previous note versions. |
| My Files & Custom Pages | Access files and custom HTML, PDF and image resources in a connected GitHub Vault. |
| News & Dictionary | Optional tools for staying informed and looking up words. |

Choose the modules that appear on your homepage in Settings. Availability depends on your selected storage, connection and the features enabled by your Oge deployment.

## OgeFloat — browser extension

**Capture while you browse.** OgeFloat is a Chrome Manifest V3 extension with a floating study toolbelt and a separate toolbar popup.

[**Download OgeFloat (.zip)**](https://oge.noyau.in/downloads/ogefloat.zip)

> Manual installation (beta): OgeFloat is distributed as a ZIP, not yet through the Chrome Web Store. The download becomes available once the maintainer publishes the packaged file to the Oge website.

- Write Quick Notes or save and append to subject Notes.
- Save the current website, access profile links and use a study timer.
- Track YouTube playlist progress and capture lesson notes when Learning Tracks is enabled.

### Install in Chrome

1. Download the OgeFloat ZIP and extract it into a permanent folder.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
4. Pin OgeFloat to your toolbar, open **Account → Sign in to Oge**, and authorize your browser.
5. Reload any open website tabs to see the floating toolbelt.

The extension defaults to `https://oge.noyau.in`. You do not need to enter a website URL or copy a token for normal sign-in. Advanced settings support trusted alternative Oge installations and manual tokens.

For updates, extract the new ZIP into the same folder, reload OgeFloat in Chrome's extension manager, and refresh open website tabs. See the [extension guide](./extension/README.md) for more details.

## Storage and architecture

Oge supports two storage modes, subject to deployment configuration:

- **MongoDB:** account-scoped app data and notes managed by the server.
- **GitHub Vault:** connected users store committed Notes and supported files in their own private GitHub repository. MongoDB supports account metadata, indexes and temporary drafts rather than permanent committed Vault Note bodies.

Session-scoped navigation caching reduces repeated data requests; explicit saves and account-specific access remain separate. Offline support is limited to supported cached reads and draft flows, not unrestricted offline synchronization.

| Layer | Technology |
| --- | --- |
| Application | Next.js (App Router), React, JavaScript |
| Authentication | Auth.js with Google and GitHub OAuth |
| Database | MongoDB |
| Personal Vault | GitHub App integration |
| Browser companion | Chrome Manifest V3 |
| Quality checks | Node.js tests, ESLint, Playwright, GitHub Actions |

## Local development

Prerequisites: Node.js 20.19+, npm, MongoDB and configured OAuth credentials.

```bash
git clone https://github.com/nikhil-dex/ogev2.git
cd ogev2
npm ci
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Fill in the required values in `.env.local` before using sign-in or database-backed features. Use [.env.example](./.env.example) for feature flags and [Google OAuth setup](./docs/GOOGLE_AUTH_SETUP.md) for configuration guidance.

```bash
npm run lint
npm test
npm run build
```

For browser tests, install the Playwright browsers and use the repository's documented test environment.

### Package OgeFloat for distribution

Bump the version in `extension/manifest.json` before packaging. The site’s notification bell uses that version for the OgeFloat update announcement. Add other announcements in `app/components/workspace-announcements.js`.

From the repository root on macOS or Linux:

```bash
mkdir -p public/downloads
rm -f public/downloads/ogefloat.zip
(cd extension && zip -r ../public/downloads/ogefloat.zip manifest.json popup.html popup.css popup.js account.html account.js service-worker.js study-timer-worker.js note-save-worker.js content.js icons -x '*.DS_Store')
unzip -l public/downloads/ogefloat.zip
```

The archive must contain `manifest.json` at its root, alongside its runtime scripts, HTML, CSS and icons. Package only the extension directory. Never include secrets or environment files.

Commit `public/downloads/ogefloat.zip` and redeploy the website. Next.js serves files in `public/` without the `public` prefix, so the stable public download address is:

`https://oge.noyau.in/downloads/ogefloat.zip`

Replace the file and redeploy whenever publishing an extension update.

## Privacy and account access

[Privacy Policy](https://oge.noyau.in/privacy) · [Terms of Use](https://oge.noyau.in/terms) · [Support](https://oge.noyau.in/support)

Maintainers should configure a public-facing support mailbox using `OGE_SUPPORT_EMAIL` and review the policies against their actual deployment and data retention practices before relying on them as legal notices.

Use the [Browser Extension management page](https://oge.noyau.in/extension) to inspect or revoke extension authorization. OgeFloat needs access to ordinary web pages to render its floating toolbelt. It sends user-initiated captures and supported learning actions to the configured Oge service; do not share connection tokens. Keep database, OAuth and GitHub App credentials server-side.

## Project status

Oge is under active development. The hosted application is available at [oge.noyau.in](https://oge.noyau.in); feature availability and production validation depend on deployment configuration. OgeFloat is a manually installed beta extension. Automated tests do not substitute for signed-in browser and production integration testing.

See [ROADMAP.md](./ROADMAP.md) for the historical implementation milestones and release gates.
