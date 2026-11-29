# Oge ChatGPT plugin — MVP roadmap

Goal: manage existing Oge Notes from ChatGPT without copying note content manually or requiring a separate OpenAI API key. The plugin must respect the owner's selected MongoDB or GitHub Vault storage.

## Milestone 1 — internal Notes tool foundation (implemented; CI pending)

Six tools: list_subjects, list_notes, get_note, create_note, update_note, delete_note.
Server-only service consumes a verified OAuth principal from the MCP transport. Read/write scopes, owner fences, bounded listing, revision checks, explicit deletion confirmation parameter and existing Vault batch writer are in place. A confirmation parameter is not proof of human approval; the host must present confirmation for destructive actions. Existing Notes interfaces remain unchanged. Uncertain writes are not automatically retried.

## Milestone 2 — account connection (implemented; CI and live acceptance pending)

Added a narrowly scoped, predefined public-client authorization-code flow with S256 PKCE, exact configured ChatGPT callback, resource binding and explicit authenticated consent. One pending code (5 minutes) and one grant (24 hours) per account are stored as hashes in the existing user record; an atomic exchange consumes the code. Grant verification checks the active account session version and resource; Settings → ChatGPT revokes the grant and pending code without touching OgeFloat. Existing account deletion removes the user record. Google/GitHub/password sign-in resumes the internal consent route. Metadata and token exchange are feature-gated. No dynamic registration, refresh tokens or public directory distribution at this stage. Set OGE_PUBLIC_SITE_URL, OGE_CHATGPT_CLIENT_ID and OGE_CHATGPT_REDIRECT_URI to the actual predefined client details; keep OGE_CHATGPT_PLUGIN_ENABLED=false until the MCP endpoint and real tests are ready. This custom implementation requires OAuth interoperability and security review; it has not been certified.

## Milestone 3 — remote MCP (implemented; CI and interoperability pending)

Added /mcp with a minimal stateless JSON-response Streamable HTTP adapter for handshake-era MCP versions (2025-03-26, 2025-06-18, 2025-11-25), tool discovery, calls, authorization challenges, and bounded JSON bodies. Public discovery exposes only schemas; all Notes calls require verified scopes. Revocation and current grant are rechecked before mutations, including within MongoDB transactions. Existing configured client supports the exact current callback-ID URI or legacy stable callback. Privacy disclosure added. This narrow adapter avoids adding an unverified dependency/lockfile change; it is not the official SDK, does not implement newer protocol revisions or general MCP features, and requires Inspector and ChatGPT compatibility testing. No public enablement until verified. The predefined OAuth client and callback must be configured from the actual ChatGPT plugin setup.

## Milestone 4 — automated integration tests passed; live acceptance pending

Added OAuth-to-MCP integration tests using the existing CI disposable local MongoDB replica set, including both owners, read-only scope, code replay, revocation, create/list/get/update/delete, stale revisions, and GitHub-selected disconnected storage. The Vault case uses the real Git batch code and a simulated GitHub Git API, not live credentials. Shared Git batch verification now includes the pinned flag, and read-only plugin calls request read-only GitHub installation permissions. Added RFC 9207 issuer identification to authorize responses (success and denial) and metadata, following https://developers.openai.com/plugins/build/auth. CI run 46293541639 passed all four jobs at 7f697b1, including the disposable replica-set integration suite. Live GitHub, MCP Inspector and ChatGPT interoperability, host-side destructive confirmation, and actual deployment acceptance remain outstanding. Privacy disclosure was added in milestone 3.

For live acceptance use a disposable subject and note only: connect using the exact predefined client/callback from ChatGPT; list subjects; create a synthetic note; read its version; update it; attempt a stale edit; confirm deletion of the disposable note; revoke and verify a subsequent call is denied. Repeat for each configured storage mode. Never use existing study content as a deletion test.

## Milestone 5 — private deployment preparation (in progress)

Added tool-level OAuth challenge metadata for ChatGPT linking and a public, non-mutating deployment smoke check. This is not a live deployment or approval.

### Deployment and connection checklist

1. Review PR #37, run the latest CI, and merge only after approval. Vercel deploys main only; keep OGE_CHATGPT_PLUGIN_ENABLED=false on initial deployment.
2. Run `node scripts/check-chatgpt-plugin.mjs https://oge.noyau.in --disabled` to verify the deployment has no exposed plugin tools.
3. Use a supported ChatGPT workspace for custom MCP servers with write tools. As of 2026-11-29, the OpenAI help article below describes full MCP writes for Business and Enterprise/Edu; Pro custom MCP connections are read/fetch only. Do not assume personal Plus can add a custom write-enabled MCP server. Check current workspace access. Public plugin directory distribution is a separate submission/review process.
4. In the custom MCP server setup, use the URL https://oge.noyau.in/mcp, OAuth and a predefined public OAuth client (token endpoint authentication method none, PKCE S256). Choose an agreed client ID (e.g. oge-chatgpt) and use exactly the redirect URI shown by ChatGPT. The callback must be on chatgpt.com and match the allowlisted URI exactly. Request both notes:read and notes:write if the host supports configuring requested scopes. Do not reuse OgeFloat tokens or expose GitHub credentials.
5. Configure OGE_PUBLIC_SITE_URL=https://oge.noyau.in, OGE_CHATGPT_CLIENT_ID to the agreed ID, OGE_CHATGPT_REDIRECT_URI to that exact callback, and OGE_CHATGPT_PLUGIN_ENABLED=true only for a controlled test deployment after review. Redeploy to apply changes. If ChatGPT needs discovery before configuration, use a separate test deployment and verified client/callback; do not relax callback validation.
6. Run `node scripts/check-chatgpt-plugin.mjs https://oge.noyau.in`. This checks discovery, handshake, tool schemas and anonymous OAuth challenge only.
7. Connect using a disposable account and perform milestone 4 live acceptance, checking that delete prompts for confirmation in the host. Revoke via Oge Settings → ChatGPT when testing ends. Tokens expire after 24 hours; reconnect when needed. Do not publish until real-account acceptance and the applicable OpenAI requirements are satisfied.
8. Rollback: set OGE_CHATGPT_PLUGIN_ENABLED=false, redeploy, revoke test grants, and rerun the disabled smoke check.

References: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt and https://developers.openai.com/plugins/build/auth .

Official references:
- https://developers.openai.com/plugins/build/mcp-server
- https://developers.openai.com/plugins/build/auth
- https://developers.openai.com/plugins/deploy/connect-chatgpt
