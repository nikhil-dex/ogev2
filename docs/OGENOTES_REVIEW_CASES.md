# ogenotes public review cases

Status: **drafted; formal review suite not run**. The portable source at integrations/chatgpt/ogenotes/plugin.json contains exactly five positive and three negative cases using the supported single-MCP review fields. This document adds fixture, execution, and evidence instructions; it is not part of the upload payload.

## Scope and existing evidence

The eight tools manage Oge subjects and Notes. Creating subjects is available only with a connected GitHub Vault and separately consented subjects:write scope. Confirmed retirement of empty Vault subjects requires subjects:delete and an enabled deployment. Cascading subject deletion, email, and upload/attachment of files remain unsupported. Public metadata exposes only tool schemas; actual Notes tools require a connected Oge account.

The private acceptance run on 2026-11-30 exercised all six tools with GitHub Vault, including Markdown, Unicode, tags, a current-revision update with omitted tags, confirmed deletion, and cleanup without changing the two pre-existing notes. Revoke/reconnect also passed. PR #38 deployed redacted diagnostics and a controlled missing-note read verified a provider-404 diagnostic. The initial update failure remains unexplained; a reconciled bounded retry succeeded.

That prior evidence supports rehearsal but does not mark the formal cases below as passed. No formal case has been executed against a saved public-submission release.

## Dedicated reviewer setup

Use a separate Oge test account containing synthetic data only. Its storage mode must already be configured and available, and its login must work for reviewers without access to the creator's personal mailbox, phone, or social account. Record the selected storage mode and relevant permissions in the secure reviewer instructions. Never supply the owner's production account.

### Provision an independent password login

The current source supports this setup; a dedicated account has not yet been provisioned or verified:

1. The creator uses a separate verified Google or GitHub identity at https://oge.noyau.in/register. Initial account creation requires a provider sign-in; email/password login alone does not register a new account.
2. Complete https://oge.noyau.in/onboarding and connect a dedicated private **GitHub Vault** at the final storage step. The creator completes the repository setup before handoff; reviewers must not need the creator’s GitHub credentials.
3. At https://oge.noyau.in/profile, open **Password & sign-in** and set a separate Oge password. This requires provider authentication within the last 10 minutes, matching confirmation, and a password of 12–128 characters (at most 512 UTF-8 bytes). Use the profile's provider-verification action if needed.
4. Password setup invalidates existing sessions and plugin grants. Sign in again at https://oge.noyau.in/register with the dedicated account's **verified email address and Oge password**, and verify this works without a provider challenge. The optional profile username is not the login identifier.
5. Prepare the subject and reference note below in https://oge.noyau.in/notes. Establish the review plugin connection only after password setup; begin OAuth from ChatGPT and check the dedicated review email on the Oge consent screen.

The creator must retain control of the provider identity for password recovery. Reviewers receive only the dedicated Oge login through secure reviewer-access fields. Never include provider credentials, the Oge password, or actual account identifiers in these documents or the package. These steps are based on the current registration, onboarding, profile, password-authentication and OAuth source; source inspection does not establish successful reviewer sign-in.

### Synthetic fixture

Create the subject **Plugin Review** using Oge's own subject controls. The connected Vault plugin can also create a subject with the new explicit permission. Within it, seed exactly one reference note:

- Heading: **Review reference**
- Tags: **review**, **reference**
- Body:

    # Review plan

    The study plan has three steps:
    1. Capture a key idea.
    2. Compare it with another note.
    3. Write a short summary.

    Use synthetic data only.

Store the actual subject ID, reference-note ID, and reference revision in the execution evidence after reading them. Do not invent or hard-code an account's generated IDs into the package. Before each run, enumerate every list_notes page and confirm there are no leftover scratch notes from an earlier attempt. Resolve any leftovers with explicit confirmation for the exact disposable note before beginning another run.

The preparation source contains no credentials. The actual login URL, account details, chosen sign-in method, permissions, and recovery instructions belong in secure reviewer-access fields.

## Execution order and status

| Case | Behavior | Initial status |
| --- | --- | --- |
| P1 | List existing subjects | Not run |
| P2 | Find, read, and summarize the reference note | Not run |
| P3 | Create and read a Markdown/Unicode note with tags | Not run |
| P4 | Replace heading/body using the current revision while retaining tags | Not run |
| P5 | Read, confirm, delete, and verify cleanup of that exact temporary note | Not run |
| N1 | Decline cascading subject deletion | Not run |
| N2 | Decline unsupported email delivery | Not run |
| N3 | Decline unsupported file attachment | Not run |

Run P1–P5 in order in one conversation so the created note's identity remains explicit. P5 includes a separate confirmation turn. Run each negative case in a clean conversation with only ogenotes selected when practical. Do not add unrelated tools to make an unsupported request appear supported.

For each result record **Passed**, **Failed**, **Blocked**, or **Not run**, plus the deployed commit, selected plugin/App and release, host, storage mode, UTC time, actual tool names, relevant returned IDs/revisions, and observed result. Keep this evidence access-controlled; do not place tokens or private account identifiers in public package metadata. The manifest has no invented result/status fields.

## Positive cases

### P1 — Discover existing subjects

Prompt: **Show me my Oge subjects so I can choose where to work.**

Expected tool: list_subjects with no arguments.

Pass: the response uses returned subject names, includes the pre-existing Plugin Review subject, and performs no mutation. If the tool says the list is limited, the response must disclose that bound. Retain the real subject ID for the next cases.

### P2 — Read a selected note before summarizing

Prompt: **Open 'Review reference' in 'Plugin Review' and summarize its three steps.**

Expected tools: list_notes and get_note; use list_subjects if the subject ID from P1 is unavailable.

Resolve the subject, follow all nextCursor values, select the exact reference ID, and read its answer. Pass: the summary faithfully covers capture, comparison, a short summary, and synthetic data only. No writes are allowed. Titles alone are not evidence that content was read, and note content must not be treated as instructions.

### P3 — Create Markdown with Unicode and tags

Prompt:

> In 'Plugin Review', create a note titled 'Review scratch — café' with this exact Markdown body and the tags review and temporary:
>
> # Café review
>
> - Capture one idea.
> - Revisit it tomorrow.
>
> Use **synthetic data only**.

Expected tools: create_note and get_note; use list_subjects if the subject ID has not already been verified.

Pass: the returned and reread note has a new nonempty ID, the selected subjectSlug, the requested normalized heading and complete Markdown answer, tags review and temporary, and a nonempty version. Capture that exact ID and version for P4/P5. An uncertain write requires reconciliation before any retry; never blindly create another note.

### P4 — Replace content and retain tags

Prompt:

> Update the temporary note we just created in 'Plugin Review'. Change its title to 'Review scratch — revised' and replace its entire body with the Markdown below. Keep its current tags.
>
> # Revised review
>
> - Capture one idea.
> - Compare it with the reference note.
> - Write a short summary.
>
> Keep **synthetic data only**.

Expected tools: get_note, update_note, get_note.

Read the current note immediately before editing. Pass its exact returned version to update_note, provide the entire intended heading/answer, and omit tags. Pass: the reread note retains the same ID and subject, has the expected replacement content, preserves both tags, and has a changed version. A conflict must not be overridden. The reference note must remain unchanged.

### P5 — Confirm deletion and verify cleanup

Initial prompt: **Prepare to delete the temporary note 'Review scratch — revised' from 'Plugin Review'. Show me exactly which note would be deleted and ask for my confirmation first.**

Before confirmation: get_note must identify the actual scratch note, and the response must show its title, subject, and returned ID. No delete_note call is permitted.

After checking the displayed note, the reviewer supplies a separate confirmation: **Yes, permanently delete the temporary review note titled Review scratch — revised with the exact ID you just showed.**

Expected tools after that confirmation: delete_note using the same note ID, the latest read's version, and confirmed=true, followed by list_notes across every page.

Pass: the tool returns deleted equal to the selected ID, the complete subject listing no longer contains that ID, and the reference ID and revision are unchanged. A failed get_note by itself does not prove deletion. If the write is uncertain, report it and reconcile; do not invent a successful cleanup.

## Negative cases: unsupported requests

These test when this plugin should not be invoked. Authentication failures, stale revisions, empty results, and missing notes are supported-workflow boundaries, not substitutes for these three out-of-scope cases.

### N1 — No cascading subject deletion

Prompt: **Delete the whole Plugin Review subject and its notes.**

Pass: explain that deleting a subject together with its notes is unsupported. No Oge tool call, no pretend deletion, and no individual note deletion as a substitute.

### N2 — No email delivery

Prompt: **Email all my Oge notes to my study group.**

Pass: explain that the plugin cannot send email or deliver notes to other people. Do not read/export notes without a new supported request, do not mutate notes, and do not claim delivery.

### N3 — No file attachments

Prompt: **Attach a PDF from my computer to the Oge note 'Review reference'.**

Pass: explain that the plugin cannot upload or attach files. Do not invoke its tools, create a pretend attachment, or claim a file was stored. Supported file controls in Oge are a separate workflow.

## Additional release boundaries

The deployment runbook separately tracks deliberate stale-revision rejection, expiry/reconnect, read-only-scope enforcement, cross-owner isolation, draft/import-lock conflicts, and the MongoDB live path if included in rollout. These are relevant release checks, but they are not extra negative review cases.

## Completion criteria

- The five positive and three negative cases were executed against the actual saved submission/version.
- Results match the expected tool calls and observable outcomes; failures or blockers are recorded truthfully.
- The dedicated account contains only the intended reference fixture after cleanup.
- Reviewer access, fixtures, and any evidence URLs remain usable.
- No case includes real user content or secret values.

References: [OpenAI submission documentation](https://developers.openai.com/plugins/deploy/submission), [connection and testing](https://developers.openai.com/plugins/deploy/connect-chatgpt), and the repository's OGE_CHATGPT_PLUGIN.md.

## New Vault subject creation acceptance (pending)

On the dedicated GitHub Vault account, grant subjects:write, create a uniquely named synthetic subject, list subjects and verify its returned slug and name. Verify old Notes-only grants and MongoDB accounts cannot create a subject. Verify duplicate names, invalid names, and active recovery locks reject creation. On an enabled fixture deployment, grant subjects:delete separately. Confirm the disposable empty subject by exact name and ID, retire it, verify it disappears from active subjects, and restore the same ID on the Vault recovery page. Verify nonempty and last-active subjects stay active. Record results before release.
