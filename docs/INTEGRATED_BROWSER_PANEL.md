# Hafize integrated browser panel

## Scope and interaction
A direct Turkish browser-open request opens a browser panel inside Hafize instead of automatically opening a separate tab. Explicit separate-tab requests retain the old path. A toolbar button opens an empty panel. Three concurrent tabs and 30 explicitly entered addresses per tab are supported. Closing the panel removes every frame, pending preview and navigation history. The panel is responsive and expands on desktop.

The embedded site is a sandboxed iframe with script execution only. It has an opaque origin and no form submission, popups, downloads, top-navigation or granted device permissions. The application only records addresses entered in the panel, not cross-origin link history or page content. The app cannot verify the actual page rendered. HTTPS, public-looking DNS names are required for initial navigation; local names, IP literals and known app origins are rejected. Browser/network policies still control subresources.

The main HTML document alone gets a frame-src HTTPS rule; all other CSP directives, frame-ancestors, authentication and CSRF remain unchanged. An external website may reject framing or require a non-opaque origin. The UI provides an explicit external action and a separate snapshot option; it never claims the frame load event proves the website is visible. The external action cannot verify remote page load either.

## Server preview
The owner-authenticated, CSRF-protected POST /api/images/browser-preview uses the existing short-lived guarded Chromium context. By default only kentrehberi.ankara.bel.tr is accepted. Additional exact HTTPS hosts may be configured in HAFIZE_BROWSER_PREVIEW_HOSTS by an operator; no automatic allowlist expansion. Redirected final URLs are checked. Screenshot data is not persisted; one global slot and a five-second admission interval bound new captures. A valid PNG header is not visual-content verification. Snapshot is explicitly noninteractive. No login, credential injection, model-controlled clicking, CDP exposure, arbitrary code or persistent server sessions are supported.

The existing shared headless browser's network guard is not equivalent to independent network/process isolation. A fully interactive persistent remote browser for arbitrary sites needs a separately isolated browser worker with sandboxing, egress controls, separate credentials and session quotas. Do not enable such functionality in the credential-bearing free application container without that infrastructure.

## Test / release
Run full quality CI, the production build and focused browser-panel-state and browser-preview tests. Verify live desktop/PWA: toolbar, direct Turkish command, address entry, tabs, back/forward, mobile sizing, popup restrictions, denied frame site, preview errors, owner-only POST, and cleanup. The real target may block embedding; verify in a signed-in browser before claiming interactive target support. Roll back via a normal revert PR; no conversation data migration or deletion.

## Active browser context for chat

For explicit current-page or GIS-layer commands without a separate URL, the current tab's entered HTTPS origin (and conventional public entry filename, if present) is appended to the outgoing user turn. Queries, fragments, other paths, history, pairing codes, session IDs and DOM are not included. The stored client chat message is unchanged. This is not proof of the actual loaded URL and may be recorded as part of the server request. The model must distinguish separate server reads from actual panel interaction. Closing the panel removes the context; switching tabs changes it. No iframe privileges, worker allowlist or model-controlled input were added. Full interactive auditing requires a separately reviewed, consented, isolated browser capability.
