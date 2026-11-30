# Platform reliability release

## Verified code audit

- Native Render image generation, upload, diagrams and screenshots previously stored image bytes and metadata only in SQLite and a local directory. Render free storage is ephemeral.
- Native scheduling endpoints previously required a separate bearer credential, while the browser uses a verified session cookie. The calendar could not list the owner's schedules under that session.
- Conversation synchronization stopped at the first malformed/oversize record and could submit an outdated local snapshot after a network delay.

## Changes

- Configured Upstash media is encrypted with a dedicated derived AES-256-GCM key. Owner namespace, object ID and chunk position are bound to ciphertext. No public object URLs or credentials. Staged chunks expire after an hour; Lua publishes the metadata, index, capacity and chunks together. Each chunk is 3 MiB maximum (base64 overhead remains below the 10 MB REST request limit).
- Maximum image size remains 8 MiB. The new image store has a conservative 96 MiB raw byte budget per owner; provider storage limits also apply. It never silently evicts a user's old image. A requested but unavailable remote store fails visibly rather than claiming local bytes are durable. Local-only development still uses the existing store.
- Generated and uploaded images, diagrams and web screenshots use the repository; private HTTP responses are no-store. The gallery reads the remote index, and vision can access persisted images.
- Calendar routes accept existing verified owner sessions with CSRF enforcement on mutations. Existing configured bearer clients retain their own identity; a different bearer subject is not merged into a browser account. Local unsecured startup still disables the API if no dedicated auth is configured.
- Sync rechecks snapshots before pushing, isolates malformed or oversized records and provides a retry. No record truncation or automatic deletion.
- Existing local image data isn't migrated by this release. Older files already lost on Render cannot be reconstructed. The local backup utility does not yet export the new remote media. Text/document, memory, and schedule storage remain separate. Provider availability, free quota and stable key configuration are required. This is not a guarantee of uninterrupted operation.

## Validation

Test the encrypted media adapter (8 MiB chunked round-trip, process replacement, owner isolation, deletion, corrupted ciphertext, partial write); verify authenticated scheduling and CSRF with a disposable task; test two devices and a large chat. On a live authenticated session generate a disposable image, verify its bytes, redeploy and verify the same URL. Tests use a fake Redis transport unless explicitly marked live.
