# Browser actions and conflict recovery

A standalone explicit browser-open command with one HTTP(S) URL is a synchronous client action. It does not call a model or claim cross-origin page load success. Popup restrictions have a clickable fallback. The server browser remains an isolated snapshot: it is not a remote interactive browser. Load events are scoped to the page session; image delivery errors have visible fallback text.

Recovery IDs use source lineage and exact content fingerprint excluding top-level update time. The full title is preserved in metadata. Collisions with edited recovery rows preserve both versions. Existing copies are not automatically removed, because they may have unique content or recovery evidence.

## Verification
Run npm run typecheck:syntax, npx vitest run public/typed/browser-open.test.ts public/typed/conversation-sync.test.ts, production build and the full quality workflow. Test direct opening in desktop and PWA, popup denial, unrelated inspect requests, two-device concurrent edits and timestamp churn. Existing duplicate cleanup and an interactive remote browser remain separate integration work.

Rollback: revert through a PR without altering user data; use the normal gated release.
