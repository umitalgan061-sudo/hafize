# Independent static website workspace

Hafize's GitHub App can develop a separately provisioned static website without reusing the Borsa or Retake source directories.

## One-time owner setup

1. Create an independent GitHub repository, initialized with a README on main. For the dental website use `umitalgan061-sudo/dis-hekimi-muayenehane`; future sites use `umitalgan061-sudo/site-<slug>`.
2. Add that exact repository to the existing Hafize GitHub App installation, with Contents and Pull requests permissions required by the existing writer. Do not grant access to every repository.
3. Add the exact repository name to Render's existing Hafize service environment, preserving other entries:
   `HAFIZE_STATIC_SITE_REPOS=umitalgan061-sudo/dis-hekimi-muayenehane`.
4. Deploy the reviewed Hafize revision. Check runtime_status and verify the exact repository with github_inspect before writing files.

The environment variable defaults to empty; it only adds named dedicated site repositories to the read list and agent writer, not the UI writer or release policy. Configuration is not proof of installation access.

## Development

Use github_develop to create a feature branch from main, write public/index.html and related static CSS, JS, SVG and text assets, then open a draft PR. Existing ticket, content credential checks and immutable commit verification remain active. No direct main writes, workflow edits, Firebase configuration edits or automatic merges are granted. Use existing independent site branches, not shared applications.

## Deployment boundary

Creating a GitHub repository, configuring a Firebase Hosting site, deploying it and buying a domain are distinct operations. The current agent does not provision these automatically. After reviewing the site, the owner can create a separate Firebase Hosting site, set its public directory to public, deploy via the official Firebase CLI and verify HTTPS. Use only a separately provisioned site; never reuse an existing project's hosting target. For a domain, follow Firebase Hosting custom domain DNS instructions after the owner acquires the domain. Do not claim deployment without a verified live endpoint.

For healthcare sites use draft placeholders until real clinician and contact details are supplied, do not solicit patient health data in a static form, and review applicable advertising and privacy requirements before public release.

## Tests

Run `npx vitest run lib/static-site-workspace.test.ts lib/github-agent-development.test.ts lib/runtime-capabilities.test.ts` and the existing CI suite. The scoped workspace does not enable an arbitrary deployment tool or change existing Borsa permissions.

## Immutable inventory check

After the commit, run `github_inspect` with `action: site_check`, the exact site repository and a full commit SHA. It verifies the matching Git tree, `public/index.html`, regular static files, file and total size limits and complete inventory. It rejects symlinks and unsupported public files. A passing inventory does not verify HTML content, accessibility, browser behavior or live deployment. The tool is read-only and cannot publish a site.

## Optional Firebase preview delivery API

After review and deployment of this implementation, a primary owner session can use GET /api/static-sites/status and POST /api/static-sites/preview with the existing CSRF header. The POST body is {repository, sha, confirm:"PUBLISH_PUBLIC_PREVIEW"}, with a full immutable commit SHA. This is a public temporary preview, not a private link. Do not include patient data or other confidential information.

Configure HAFIZE_STATIC_SITE_FIREBASE_TARGETS as comma-separated repo=siteId entries; example: umitalgan061-sudo/dis-hekimi-muayenehane=hafize-site-dental. Only explicitly configured separate static repos and unique hafize-site-* targets are accepted. Create a dedicated Firebase project first; configure its numeric project number in HAFIZE_STATIC_SITE_FIREBASE_PROJECT_NUMBER. Existing Hosting targets must be USER_SITE resources in that exact project. HAFIZE_STATIC_SITE_FIREBASE_SERVICE_ACCOUNT is a server-only dedicated Hosting service-account JSON secret; grant only the permissions required for this isolated project and never paste the secret into the chat or GitHub. No automatic billing changes, Firebase project creation or domain registration are implemented. Permanent publication is a separate, disabled-by-default owner workflow described below. The owner can also publish directly from chat using /site-preview <repository> <40-character SHA> PUBLIC. The exact command is interpreted by the server, not executed by a language-model tool.

The server verifies the exact Git commit and tree and every blob hash, enforces static file limits, scans for recognizable plaintext secrets, creates the temporary channel and version, uploads gzipped SHA256-addressed content, finalizes, and releases only to the preview channel. The public release marker is a separate CDN observation. A repeat checks the deterministic channel with GET first. If the exact public marker and provider release agree, it returns the existing receipt without a new deployment; if the channel exists without matching evidence, it stops without a mutation. A missing channel can be created. No blind retry after a conflict or uncertain provider result. The provider integration is tested with mock responses, not actual Firebase credentials. Official API: https://firebase.google.com/docs/hosting/api-deploy and https://firebase.google.com/docs/reference/hosting/rest/v1beta1/sites.channels.releases/create .

## Project-bound site creation and readiness

The owner can send /site-status <repository> for a read-only preflight of GitHub access, initialized main and Firebase site identity. /site-create <repository> CREATE creates only the configured additional Hosting site, after verifying the GitHub repository's main ref. Equivalent owner-only endpoints: GET /api/static-sites/readiness?repository=... and POST /api/static-sites/provision with {repository, confirm:"CREATE_DEDICATED_HOSTING_SITE"} (CSRF header required). A dedicated project must already exist and its Hosting API and scoped service account must be configured. The numeric project number is required for preview publishing too. The service account needs firebasehosting.sites.get and, for creation, firebasehosting.sites.create. A failed or ambiguous request is not blindly retried; the next request checks for existence first. No default site, arbitrary target, billing, or existing project changes. The default URL reported by the provider is not evidence of published content.

Optional GitHub creation: set HAFIZE_STATIC_SITE_REPO_CREATION=true, explicitly list the intended repo in HAFIZE_STATIC_SITE_REPOS, and grant the existing GitHub App the narrow Repository creation (write) permission. The owner can then send /site-repo <repository> CREATE or POST /api/static-sites/repository with {repository, confirm:"CREATE_PRIVATE_REPOSITORY"} and the existing CSRF header. The server checks the installation account and permission, exchanges a separate creation-only token, creates a private README-initialized repo, and independently checks access and main. If app access is not yet available, add just that repository in the existing installation settings. No generic /user/repos access, Administration write requirement, personal token or blanket installation access is introduced. Existing or inaccessible names are never overwritten; a provider conflict is reported. Provider behavior remains unverified until a real configured call succeeds. See GitHub REST repository creation docs and the October 2026 least-privilege permissions update.

## Immutable source quality audit

After site_check, use github_inspect action=site_audit with the exact full commit SHA. The server reads the verified Git blob bundle and performs bounded source-only checks: title, page language, responsive viewport, description, H1 count, duplicate IDs, missing image alt attributes, local HTML/CSS resource and anchor references, invalid UTF-8, recognizable credential patterns, and form/iframe privacy review. No external URLs or scripts are executed. The preview publisher blocks source errors (invalid encoding or potential plaintext credentials), and reports warning counts; warnings need review. This is a heuristic, not browser rendering, WCAG certification, clinical/legal review or proof that links on remote websites work. The current textual static bundle does not accept binary images.

## Explicit permanent release (opt-in)

Set HAFIZE_STATIC_SITE_LIVE_PUBLISH=true only for a dedicated, exclusively managed static-site project. The owner runs /site-live-status <repository> to read the existing live version, then /site-publish <repository> <exact full main SHA> <existing version ID or EMPTY> PUBLIC after reviewing the exact public preview and all content. Equivalent owner-only endpoints are GET /api/static-sites/live?repository=... and POST /api/static-sites/publish with {repository, sha, expectedVersion, confirm:"PUBLISH_REVIEWED_PRODUCTION"}, using the existing session CSRF header. The preview must correspond to the exact main commit (a squash merge creates a new SHA, so preview the final main SHA again). Fix all source audit warnings/errors before permanent publication; the heuristic can produce false positives and cannot replace a browser or legal review. No production publishing when a target or credential is absent.

The publisher compares every provider version file hash with the exact Git bundle, verifies the preview marker and homepage bytes, creates a separate finalized version without preview noindex headers, and rechecks main and the expected live release just before updating the live channel. Accepted release and confirmed public marker/homepage are reported separately. Repeating an already verified release returns the existing receipt without deploying again. Existing different content is never replaced without the explicit expected version; concurrent external publishers must be excluded because the provider does not expose an atomic compare-and-swap release. An uncertain result requires live-channel inspection before another request. This operation neither purchases domains nor changes billing. All tests use mock provider responses until real credentials are configured.

Reference: https://firebase.google.com/docs/hosting/api-deploy ; https://firebase.google.com/docs/reference/hosting/rest/v1beta1/sites.channels.releases/create ; https://firebase.google.com/docs/reference/hosting/rest/v1beta1/sites.versions.files/list .
