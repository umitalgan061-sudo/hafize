# CBS-only owner browser mode

## Purpose

This mode lets the authenticated owner use the isolated browser worker to inspect the public Ankara Metropolitan Municipality agricultural GIS application without enabling general-purpose internet browsing.

## Exact target policy

The top-level URL must be HTTPS on the exact host `cbs.ankara.bel.tr`, with no explicit port, credentials, or backslash/control characters, and its path must be exactly `/tarimsalcbs` or begin with `/tarimsalcbs/`.

Examples:

- Allowed: `https://cbs.ankara.bel.tr/tarimsalcbs/en/`
- Denied: `https://cbs.ankara.bel.tr/`
- Denied: `https://cbs.ankara.bel.tr/tarimsalcbs-evil/`
- Denied: any other host, HTTP URL, private IP, non-default port, or credential-bearing URL.

The same per-session URL policy is applied to direct navigation, model-selected navigation, tab opening, browser history, redirects/captured URLs, and pop-up adoption.

## Enablement

Set both variables using the exact value `owner-only`:

- Main Hafize service: `HAFIZE_CLOUD_CBS_ONLY=owner-only`
- Browser worker service: `HAFIZE_BROWSER_WORKER_CBS_ONLY=owner-only`

Do not set either general-web flag. The worker reports `generalWeb:false` and `cbsOnly:true` from `/health` when narrow mode is active.

The main app still requires its existing, authenticated owner-only browser route and configured worker origin/token. The new flags do not alter or replace those safeguards.

## Network and content safeguards

- The existing isolated egress proxy, DNS/IP checks, private-address and metadata blocking remain in place.
- CBS-only mode does not enable arbitrary external hosts. Map resources outside the existing egress allowlist may fail until individually reviewed and explicitly allowlisted.
- The shared browser has one live tab under the current 512 MB worker design.
- The browser worker returns a bounded screenshot and the existing safe page observation (visible text, headings, links, buttons, controls, and tables).
- Password, authentication-code, card, and other sensitive input surfaces remain excluded from automated reads.
- Downloads remain denied; arbitrary JavaScript execution and unrestricted CDP access are not exposed.
- Browser navigation is not equivalent to successful GIS-layer validation. Feature services, map tiles, and third-party layers require independent status, attribution, licence, and data-freshness checks.

## Operational rollout

Deploy the worker before the main app. Verify its `/health` response reports `ok:true`, `generalWeb:false`, and `cbsOnly:true`. Then deploy the main app and verify that opening the exact CBS application URL chooses the live owner browser rather than an unreadable cross-origin iframe.

Do not report the GIS page as inspected unless the browser has supplied an actual observation and screenshot. A browser frame alone only proves that an image was returned.

## Rollback

Disable narrow mode by removing or changing `HAFIZE_CLOUD_CBS_ONLY` and `HAFIZE_BROWSER_WORKER_CBS_ONLY` from their exact values, then deploy each service. Do not enable general web as a workaround.
