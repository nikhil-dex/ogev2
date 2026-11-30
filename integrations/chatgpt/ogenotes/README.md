# ogenotes public-upload preparation source

This directory is a separate preparation source for a future public submission. It does not update, replace, install, or publish the existing private cloud app. No upload archive has been produced.

## Identity and boundaries

- Intended product display name and portable package name: **ogenotes**.
- Intended developer display: **Nikhil**, explicitly requested by the creator. Verification and selection of the public developer identity remain pending. These fields do not assert that the identity has been verified.
- Working private plugin to preserve: plugin_asdk_app_6b0c7f11432c819183938cd36612aadb.
- Working App to preserve: asdk_app_6b0c7f11432c819183938cd36612aadb.
- Existing hosting and OAuth endpoint: https://oge.noyau.in/mcp.
- The private app's account-derived byline is separate from its description. A public portal may use the selected verified publisher identity instead of manifest text. Verify the saved publisher before submission.

The author-supplied upload must contain no App binding. Do not add .app.json, apps declarations, private App IDs, or a replacement private plugin to the upload. Preserve any App bindings the Developer Portal itself generates in its saved release. Confirm the intended existing integration and publication ownership in the supported portal flow before conversion or submission; this source alone does not establish that mapping.

## Intended upload inventory

Only these files belong in the future public upload:

    plugin.json
    mcp.json
    assets/ogenotes-logo.png

README.md and validate-package.mjs are preparation utilities and are excluded from that inventory. The review and recording documents live under the repository's docs directory and are also not upload payloads. Do not archive the old private portable package.

The upload contains one real remote Streamable HTTP MCP server, with the existing predefined public OAuth client. It contains no Skills, app bindings, UI capabilities, hooks, fixed authentication headers, credentials, or reviewer secrets. OAuth endpoints are discovered from the existing server metadata; the configured client has no client secret.

## Prepared materials

- Display text, category Productivity, three starter prompts, five review prompts, release notes, and exactly five positive plus three negative review cases.
- Real square PNG reused unchanged from the Oge brand asset: 1254 × 1254, 1,472,334 bytes. The black mark on its own opaque light background remains legible on light and dark host surfaces. The same asset supplies the listing logo and composer icon.
- All four public listing URLs verified by an unauthenticated fetch and content inspection on 2026-11-30 after PR #39 deployed: the ogenotes website, support, privacy, and terms. The website identifies ogenotes and Nikhil; support exposes a private contact channel and issue reporting; privacy explicitly covers the ChatGPT integration.
- Existing private acceptance evidence is summarized in the repository's OGE_CHATGPT_PLUGIN.md. It is separate from execution of the formal submission cases.

Optional dark-mode assets and brand colors are omitted. They are not required and do not block preparation.

## Creator-confirmed availability and pricing

On 2026-11-30, the creator explicitly selected free access and all supported countries.

- `review.commerce` is the JSON boolean `false`; `commerce_description` states that ogenotes is free, with no sales, payments, paid access or subscriptions.
- `publication.countries` is explicitly `[]`. Under the submission format, this removes plugin-specific country restrictions and targets all platform-supported countries when published. Omitting the field would preserve existing targeting instead.
- These declarations describe the intended public release. The ChatGPT plugin remains private until review and publication are completed. They do not change ChatGPT's own availability or account requirements.

## Verification status and remaining materials

The following facts must be completed rather than guessed:

| Item | Current state |
| --- | --- |
| Selected verified developer identity | Pending; intended display Nikhil differs from the private account-derived byline |
| websiteURL | https://oge.noyau.in/ogenotes verified without authentication after PR #39 deployed |
| Demo recording URL | Omitted; no recorded and hosted walkthrough has been verified |
| Dedicated reviewer access | Pending; keep account credentials and sign-in details in secure portal fields only |
| Five positive and three negative review-case runs | Not run as this formal suite; see the review-case document |
| Country targeting | Confirmed: all supported countries; publication.countries is [] |
| Commerce declaration | Confirmed: free use; review.commerce is false with an explanatory description |
| Final portal connection, scans, attestations, and saved metadata | Not performed |

The country and commerce choices come from the creator's explicit instruction. Verified identity and successful review remain unconfirmed. Do not put placeholder URLs, real user notes, account credentials, or test results inside unsupported manifest fields.

## Offline validation

From the repository root:

    node integrations/chatgpt/ogenotes/validate-package.mjs

To make missing public metadata fail the command as well:

    node integrations/chatgpt/ogenotes/validate-package.mjs --require-metadata

The validator checks the package's supported field shapes, known endpoint/client configuration, exact case counts and field types, asset format/dimensions/size, app-binding exclusions, and obvious credential patterns. It also checks tool annotations against the actual local eight-tool contract. It makes no network calls, creates no archive, and cannot verify identity, website contents, reviewer access, a video, or review outcomes.

A successful offline check is not a statement that this package is ready to submit. The generic portable JSON schemas do not describe every OpenAI extension; host ingestion and portal validation remain required.

## Handoff sequence

1. Resolve the selected verified publisher identity. Preserve the confirmed free-access and all-supported-countries declarations, and recheck the listing URLs in the final package.
2. Prepare the dedicated reviewer account and synthetic fixtures; run and record the formal cases.
3. Record real interactions, inspect playback, host the video, and verify anonymous/reviewer access. Add only the verified URL to review.demo_recording_url.
4. Recheck the final metadata and artifact inventory, then create one archive from the intended inventory when authorized.
5. Use the supported public submission flow for the intended publisher and integration. Confirm the imported name, endpoints, OAuth callback, generated bindings, metadata, and current version.
6. Complete final connection checks, scans, and developer attestations. Submission for review and publishing an approved release are separate actions.

## References

- [Plugin package format](https://developers.openai.com/plugins/build/plugins)
- [Upload and submit a plugin](https://developers.openai.com/plugins/deploy/submission)
- [Connection and testing](https://developers.openai.com/plugins/deploy/connect-chatgpt)
- [Review cases](../../../docs/OGENOTES_REVIEW_CASES.md)
- [Demo walkthrough](../../../docs/OGENOTES_DEMO_WALKTHROUGH.md)
