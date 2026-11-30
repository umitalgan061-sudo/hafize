# Account-scoped conversation synchronization (Render)

The native Render application uses its existing verified server owner session; no change to login credentials or authentication privileges. The legacy Firebase/Google-sign-in facade uses a separate Firestore store. This release does not bridge different origins or migrate Firebase user documents into the Render account automatically.

## Storage and behavior

- Existing UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN and stable HAFIZE_MASTER_KEY (or the existing stable auth-secret recovery fallback) configure the remote store. Do not rotate the storage key without a migration.
- The server derives an opaque per-owner namespace using HMAC. Conversation bodies are compressed and AES-256-GCM authenticated/encrypted with owner, ID and revision bound to the ciphertext. No TTL is set.
- Each record is revisioned. Compare-and-set prevents stale writers from silently overwriting newer records. A simultaneous edit is preserved as a separate deterministic conflict copy rather than silently discarding either version. Deletion writes a permanent tombstone for the original ID; a genuine concurrent edit can be preserved under a separate ID.
- Initial synchronization imports existing valid browser history from each signed-in device. Missing or invalid local storage is not a deletion request. Only an explicit delete/clear action queues remote deletions. Clear applies to the chats in the current list, not unseen remote records.
- Foreground polling is activity-aware (about 12 seconds when active, 45 seconds when idle). Local saves trigger a debounced sync; online/focus triggers immediate catch-up. Pulls are deferred while the active chat is generating or being edited. The status line and retry button reflect the actual exchange.
- The store is bounded at 20,000 records including tombstones, and 6 MiB per serialized conversation; errors are surfaced without truncating a record. Existing browser history still uses localStorage, so browser quota may limit the number of downloaded conversations. Upstash capacity/request limits and availability also apply. Do not enable eviction for the conversation store. This is not an unlimited storage or offline delivery guarantee.
- Attachments and generated image binary data use the existing media storage; syncing a conversation preserves its references but does not make ephemeral media durable.
- Existing history on other devices must be opened on the same Render origin and authenticated to import it. The old Firebase origin and unauthenticated local runtime are not automatically imported.

## Verification

1. Open the Render application with its current account on two devices. Confirm the status line shows "Sohbetler eşitlendi" after each sync.
2. Create a disposable chat on A, then open/focus B and verify the full chat. Rename it on B, confirm on A.
3. Disconnect B, add a message, reconnect; confirm the resulting history. Concurrent changes must not silently overwrite each other.
4. Delete a disposable chat on A; confirm B removes it and a stale offline snapshot does not restore the original ID.
5. Restart the server and check that a saved disposable chat remains available. Check Upstash limits without exposing credentials or chat text.
