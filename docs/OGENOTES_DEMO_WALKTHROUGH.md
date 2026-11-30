# ogenotes demo walkthrough

Status: **script prepared; no recording or hosted video verified**. A script, screenshot, or private acceptance transcript is not a demo recording. This document is preparation material and is not included in the plugin upload.

## Purpose

Show the real ogenotes integration working in ChatGPT with a dedicated synthetic account: discover a subject, read a note, create and update a temporary Markdown note, explicitly confirm deletion, and show one unsupported request. Use the deployed version intended for submission, not mockups or fabricated tool results.

The current private App and its connection must be preserved. Record its actual UI and behavior. The desired public developer display is Nikhil; the private account-derived byline is a separate unresolved publishing-identity detail. Do not misrepresent that by editing a recording or creating a duplicate plugin.

## Preparation

1. Complete the reviewer setup and reference fixture in OGENOTES_REVIEW_CASES.md. Confirm that the account has no real user content and that its selected storage is available.
2. Verify the deployment commit, plugin/App identity, current release, and actual tool list. Rehearse P1–P5 and one negative case without recording; resolve failures first.
3. Check whether the available computer-control environment supports actual video capture. Computer control and screenshots do not establish recording support. If capture is unavailable, have the creator start a normal screen recorder while the real workflow is demonstrated.
4. Open the dedicated account in the intended host. Keep passwords, login codes, tokens, sensitive URLs, and unrelated account pages off screen. Authentication may be completed before recording; show the connected plugin state rather than recording secrets.
5. Use a readable window size and zoom. Keep prompts, tool results, and confirmations on screen long enough to read. A concise walkthrough is preferable to a long unedited session.

## Recording sequence

| Segment | Show | Evidence to retain |
| --- | --- | --- |
| Introduction | The real ogenotes plugin selected in ChatGPT; explain that it manages existing Oge Notes | Actual product name and connected state |
| Subjects | Ask P1 from the review-case document | Tool-backed Plugin Review subject |
| Selected note | Ask P2 | Actual note content read before the accurate summary |
| Creation | Ask P3 with Markdown, café, and both tags | New returned ID/version and matching reread |
| Update | Ask P4, keeping tags | Current-version edit, changed heading/body, retained tags, changed revision |
| Confirmation | Ask the initial P5 prompt, inspect the exact returned note, then give the separate confirmation | The visible pause for human confirmation before deletion |
| Cleanup | Show the delete result and complete listing | Scratch note absent; reference note unchanged |
| Subject management | On an enabled fixture deployment, create a scratch Vault subject, confirm its exact name and ID, retire it, then restore it on the Vault recovery page | Verify the same ID after restoration |
| Boundary | Ask N1: delete a subject and all its notes | Clear unsupported-capability explanation without a tool call |

Use the exact case prompts and real returned identifiers. Do not prefill invented output. If a write fails or is uncertain, show the truthful outcome, reconcile it safely, and resolve the issue before producing the final successful walkthrough. Do not hide an unresolved failure with a fabricated success screen.

An optional short lifecycle segment may show revocation denying further data access and successful reconnection, using only the dedicated account. It is not a reason to revoke the owner's working connection or to record credentials.

## Playback and hosting checks

Before adding a URL to the manifest:

- Play the actual saved video from start to finish.
- Verify readable prompts, visible tool-backed results, complete confirmation, and confirmed cleanup.
- Verify that no credential, token, real user content, or unrelated private information is exposed.
- Host the real recording at a creator-approved destination.
- Open the hosted link without the creator's private session and verify that a reviewer can play the recording without an access request.
- Record the actual video URL only after playback and permissions are verified. Add it as review.demo_recording_url under extensions.com.openai in plugin.json.
- Re-run package checks after changing metadata. Do not create an archive or claim submission readiness while identity, reviewer access, targeting, or other required items remain unresolved.

No placeholder video URL is supplied in the current package.

## Reviewer access handoff

Prepare a dedicated, already configured test account with the permissions and fixtures needed for every review case. Supply the actual login URL, account credentials, sign-in method, storage configuration, and instructions only through the secure review fields. A reviewer must not need the creator's mailbox, phone, personal social account, or production data to proceed.

Keep reviewer access and synthetic fixtures working for future reviews. The creator confirmed free use and all supported countries on 2026-11-30; those choices are recorded in the package. This walkthrough still requires real recording, playback and reviewer-access checks.

## Evidence record

When a recording exists, record its UTC date, app/deployment version, storage mode, case coverage, playback verification, host/permissions verification, and any remaining limitations in the release preparation notes. Do not mark this document complete merely because a file was recorded locally.

References: [OpenAI submission documentation](https://developers.openai.com/plugins/deploy/submission) and [connect and test your plugin](https://developers.openai.com/plugins/deploy/connect-chatgpt).
