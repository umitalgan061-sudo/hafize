# Review-only interface prototype

Release status: **HOLD**. This is source for an isolated design review, not a new Windows release and not a workaround for endpoint security. The existing incident and IT review requirements in ../SECURITY_REVIEW.md remain in force.

## Scope
- Turkish responsive interface with clearly labeled illustrative checklist.
- In-memory consent and simulated session state.
- Seven canned scenarios: normal, low confidence, ambiguous target, window change, pointer movement, pause, expiry.
- Cancellation, revocation and reset invalidate pending completion via epoch.
- No access to operating system, screenshots, global input, clipboard, network APIs, credentials, inference, startup or install.
- Checklist completion never changes HOLD, never grants approval and never activates real capabilities.
- Restrictive page CSP; only local source files permitted for script/style. No telemetry or storage.

## Verification
The pure state machine and its 34 assertion test function were executed successfully in the development JavaScript environment prior to commit. The source and test are retained in this directory for authorized review. Browser rendering, accessibility inspection, Windows integration and security scanning are not verified. No production deployment or executable package is provided.

## Acceptance criteria for future work
- Authorized reviewers must approve the actual endpoint capabilities and exact artifact independently of this UI.
- Review keyboard focus, screen reader status, contrast, narrow layouts and cancellation behavior in a permitted test environment.
- No linkage to the existing screen-pointer runtime until the incident is resolved and authorization is recorded.
- No release approval from this prototype, even if every illustrative checklist item is checked.

Rollback: remove the review-prototype directory from the draft branch. The main branch and production service remain unchanged.
