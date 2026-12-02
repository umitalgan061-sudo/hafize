# Hafize — izinli çalışma alanı

Route candidate: /practice/index.html (not deployed). This isolated web page is for personal practice materials that the user is permitted to use. It does not replace or circumvent the blocked Windows companion, institution policy, exam restrictions, or endpoint protection.

Features: manual question bank (2–6 choices, at most 40 questions); source-provided answer key; explanations; feedback after submission; progress, results and retry of incorrect answers. An optional image picker previews PNG/JPEG/WebP locally, after permission acknowledgement; preview can be removed and object URLs are revoked. No OCR, automatic answer inference, device capture, pointer movement, background monitoring, installation, persistence, or network requests from the workspace code. The explicit link back to the existing Hafize chat is normal navigation; that separate service can process and retain uploads under its own policies. The study prompt asks for explanations and similar exercises, not automatic answering of another application.

Security: untrusted text uses textContent; no HTML injection, storage, credentials or remote resources. Page CSP denies connections and limits images to blob URLs. Source data lives in memory only. The preview is not a guarantee that institutional policy permits the material. Files are limited to 8 MB and decoded images to 24 million pixels; decoding itself remains browser-dependent.

Verification: 30 assertions of the pure study engine passed in a JavaScript execution environment before commit. Browser UI, file decoding, production CSP, static hosting, existing service worker behavior, and full repository CI are not verified. The route uses the existing static server's .mjs MIME type. The built-in sample is a geometry practice question with a known answer.

Review in an authorized development environment: verify keyboard navigation, screen-reader feedback, small screens, rejection of oversized and malformed images, revoking permission during async decode, score and retry, no outgoing API requests, and unchanged existing Hafize chat behavior. Release only after applicable policy and CI review. Rollback: revert this PR; no database, provider or deployment settings change.

## Iteration 2

Adds question editing, ordering, random shuffle and Turkish case-insensitive search; explicit skipping, separate skipped count, retry of skipped and incorrect questions, round counter and immutable first-pass score. Editing and ordering are disabled during active practice. Existing 30 engine assertions plus 20 additional assertions executed successfully in a JavaScript environment; UI module syntax was also checked. Browser DOM, production hosting and full CI remain unverified. No automated screen acquisition, pointer control, or external service integration was introduced.
