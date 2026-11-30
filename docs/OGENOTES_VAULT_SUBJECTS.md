# Vault-only subject management in ogenotes

Connected GitHub Vault accounts can grant `subjects:write` to create a subject and `subjects:delete` to retire an empty subject. Existing Notes grants require fresh consent for these actions. Subject metadata stays in MongoDB and the existing note-storage selection still applies.

Empty-subject retirement requires `OGE_CHATGPT_VAULT_EMPTY_SUBJECT_DELETE=true`, the exact subject ID and name, and explicit confirmation. The coordinator uses a read-only GitHub client, checks the snapshot and current head, fences writers, and rejects subjects with notes, drafts, pending index entries or linked learning tracks. At least one active subject must remain.

Retirement retains a locked subject record and a journal receipt. Active selectors hide it. Restore the original ID from the signed-in Vault recovery page at `/vault/subjects/recovery` using the original connected repository. An uncertain transaction retains its fence for reconciliation. Release verification requires an enabled disposable account and fresh host consent.
