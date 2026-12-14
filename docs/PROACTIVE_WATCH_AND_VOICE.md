# Proactive public watches and voice results

A completed chat answer with an unresolved future condition and public HTTPS source can display a proposal. Nothing is scheduled by the proposal alone; a user click sends an authenticated, CSRF-protected request to the existing task-results namespace. The proposal's condition and sources are visible and editable. There is at most one proposal per latest answer.

The hourly rule checks at most two approved public HTTPS URLs through the existing guarded web reader. It accepts an exact source quotation only after the model marks the full condition positive; no tool access is granted to the classifier. Unknown, unavailable, negative, unreadable, cross-origin redirected and unmatched observations do not create a result. This is evidence matching, not a guarantee of source truth or semantic correctness. A SPA that exposes no readable evidence remains unconfirmed. Conditions expire after seven days, can be removed, and duplicate approvals reuse a matching rule. The result uses a deterministic result ID and disables the rule. Owner IDs are not exposed.

The browser's task-result panel can read a result using the selected Turkish voice and open the result's chat in the existing interactive voice mode. No fake incoming call, microphone auto-start, PSTN/SIP, or background push subscription is implemented. Browser audio and microphone require user interaction and permission.

## Release limits

The existing rule and task-result stores are encrypted SQLite in HAFIZE_DATA_DIR. This is NOT guaranteed durable on Render Free across restarts, and the server must be awake for hourly checks. Do not advertise permanent/closed-app delivery until durable cloud watch storage, idempotent distributed execution and authorized push/telephony are tested. The task-schedule Upstash adapter is separate and does not automatically persist rules. Real phone calls need an opt-in verified recipient, configured lawful provider, signed callbacks, consent, quota and cost caps; these are not supplied by this change.

Before merge: run typecheck, Vitest and existing rule/task-notification/voice/PWA tests. Test the authenticated create/list/remove path and service-worker refresh; confirm the actual production persistence configuration, source reader, model and Turkish voice. Do not claim live until the deployed commit is confirmed.
