# Awesome Free AI Coding — Hafize discovery integration

Source: [mvalentsev/awesome-free-ai-coding](https://github.com/mvalentsev/awesome-free-ai-coding), MIT License, Copyright (c) 2026 Mikhail Valentsev. The catalogue and updater code are not vendored; Hafize reads the publisher's generated `index.json` over HTTPS and keeps only an in-process last-known-good copy.

## What Hafize reads

- Published index: https://mvalentsev.github.io/awesome-free-ai-coding/index.json
- Source repository: https://github.com/mvalentsev/awesome-free-ai-coding
- Provider detail pages and model IDs are copied into a bounded, read-only view.
- Active offers are separated into API free tiers, aggregators, coding agents/IDEs/CLIs and introductory trials.
- Only records that explicitly declare `api.openai_compatible: true` are shown as OpenAI-compatible. A desktop coding agent is not represented as an API provider merely because it bundles free model use.
- Card requirements, model IDs/families, listed limits, last-verified dates and data-use disclosures are preserved as published metadata.

The upstream README is a point-in-time list. Its verification dates cover the offer, not a guarantee that every model or account works. A provider may change its terms, model IDs, quotas or regional access between probes.

## Hafize commands

Run these as the authenticated owner in Hafize's main agent:

- `Ücretsiz kodlama kataloğu` — summary and highlighted no-card API offers.
- `Ücretsiz kodlama APIleri` — OpenAI-compatible API and aggregator offers.
- `Ücretsiz kodlama ajanları` — installed coding agents, IDEs and CLIs.
- `Ücretsiz kodlama kart istemeyenler` — no-card OpenAI-compatible endpoints.

The first request fetches the fixed published index. Later requests use a 12-hour cache. The reader enforces a fixed source URL, HTTPS-only provider links, an 8-second timeout, a 4 MiB body limit, a 14-day snapshot age limit, exact source/site identity, duplicate-ID checks and stale-last-good fallback. It does not fetch provider endpoints, test API credentials or make inference requests.

## Strict non-routing boundary

This is a discovery catalogue, not an active provider pool:

- No provider is added to Hafize's fallback chain or agent model router.
- No API key is created, requested, stored or forwarded.
- No model is automatically enabled because the directory lists it.
- Free trials, card requirements, published quotas and data-use/training notices remain visible; a free label is not an entitlement guarantee.
- No reverse proxy, credential sharing, unofficial gateway or quota-evasion flow is implemented.
- The catalogue command is owner-authenticated and refresh occurs only when explicitly requested; application startup makes no request.

To use a listed provider, review its current terms, model-specific free status, region and privacy policy at the vendor's own page. Configure the provider through Hafize's separately reviewed adapter process rather than copying an arbitrary base URL from this directory into runtime configuration.
