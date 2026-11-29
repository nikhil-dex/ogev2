# Oge ChatGPT plugin — MVP roadmap

Goal: manage existing Oge Notes from ChatGPT without copying note content manually or requiring a separate OpenAI API key. The plugin must respect the owner's selected MongoDB or GitHub Vault storage.

## Milestone 1 — internal Notes tool foundation (implemented; CI pending)

Six tools: list_subjects, list_notes, get_note, create_note, update_note, delete_note.
Server-only service consumes an authenticated principal supplied by a future OAuth layer. No public Notes MCP route exists yet. Read/write scopes, owner fences, bounded listing, revision checks, explicit deletion confirmation parameter and existing Vault batch writer are in place. A confirmation parameter is not proof of human approval; the host must present confirmation for destructive actions. Existing Notes interfaces remain unchanged. Uncertain writes are not automatically retried.

## Milestone 2 — account connection (implemented; CI and live acceptance pending)

Added a narrowly scoped, predefined public-client authorization-code flow with S256 PKCE, exact configured ChatGPT callback, resource binding and explicit authenticated consent. One pending code (5 minutes) and one grant (24 hours) per account are stored as hashes in the existing user record; an atomic exchange consumes the code. Grant verification checks the active account session version and resource; Settings → ChatGPT revokes the grant and pending code without touching OgeFloat. Existing account deletion removes the user record. Google/GitHub/password sign-in resumes the internal consent route. Metadata and token exchange are feature-gated. No dynamic registration, refresh tokens or public directory distribution at this stage. Set OGE_PUBLIC_SITE_URL, OGE_CHATGPT_CLIENT_ID and OGE_CHATGPT_REDIRECT_URI to the actual predefined client details; keep OGE_CHATGPT_PLUGIN_ENABLED=false until the MCP endpoint and real tests are ready. This custom implementation requires OAuth interoperability and security review; it has not been certified.

## Milestone 3 — remote MCP (pending)

Add HTTPS /mcp Streamable HTTP transport using the official MCP SDK; use OAuth metadata and protected-resource discovery. Advertise tool metadata and verify every bearer token. Return bounded, structured results and useful errors. Mark destructive tools correctly and test host confirmation behavior. No remote endpoint until authorization is ready.

## Milestone 4 — real-account testing (pending)

Test MCP Inspector and a private ChatGPT connection. Verify both storage modes, cross-account isolation, expired/revoked authorization, concurrent edits, pagination, and create/read/update/delete using disposable notes. Test uncertain save handling and confirm that GitHub notes never fall back to MongoDB. Update privacy policy for the new data flow before public distribution.

## Milestone 5 — distribution (pending)

Deploy only after review and passing CI; configure the custom MCP connection in ChatGPT, then consider plugin directory submission. No claim of approval or availability until verified.

Official references:
- https://developers.openai.com/plugins/build/mcp-server
- https://developers.openai.com/plugins/build/auth
- https://developers.openai.com/plugins/deploy/connect-chatgpt
