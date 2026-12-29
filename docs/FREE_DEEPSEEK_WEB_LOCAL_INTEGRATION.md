# DeepSeek Web — optional local gateway for Hafize

Source reviewed: [atharvotech/FreeDeepseekAPI-EN](https://github.com/atharvotech/FreeDeepseekAPI-EN), MIT licensed. Its license credits ForgetMeAI as the original project author and Atharvotech for the English translation and modifications. This document describes a narrow integration through its OpenAI-compatible local interface; Hafize does not vendor or execute the proxy code.

## What the source actually is

FreeDeepseekAPI-EN is a local Node.js proxy around the DeepSeek Web chat application. It uses a dedicated logged-in browser profile and DeepSeek's undocumented/reverse-engineered web endpoints. Its own documentation warns that those endpoints are unofficial and may change without notice. It is not the official DeepSeek API, and "free" availability, quotas, account eligibility and service terms are not guaranteed.

The source exposes `GET /v1/models` and `POST /v1/chat/completions`, plus optional Anthropic/Responses shims. Hafize uses only the OpenAI-compatible model-list and non-streaming text-chat routes.

## Hafize integration

Set these server-side variables only on the machine running both Hafize and the proxy:

```dotenv
HAFIZE_LOCAL_MODEL_ENABLED=true
HAFIZE_LOCAL_MODEL_PROTOCOL=deepseek-web
HAFIZE_LOCAL_MODEL_BASE_URL=http://127.0.0.1:9655/v1
HAFIZE_LOCAL_MODEL_API_KEY=<same random value as the proxy PROXY_API_KEY>
```

The `deepseek-web` protocol is disabled by default. It uses the existing loopback-only OpenAI-compatible adapter; no npm dependency or DeepSeek cookie/token handling is added to Hafize. The available model aliases are discovered from the proxy's `/v1/models` response rather than hard-coded. The upstream README currently documents aliases such as `deepseek-chat`, `deepseek-reasoner`, and search/expert variants, but the local proxy's live model list is authoritative for that installation.

## Windows local setup outline

1. Clone the upstream project from its official repository on the same Windows computer that runs the local Hafize backend.
2. Run `npm install` (the reviewed upstream package currently declares no runtime npm dependencies).
3. Run `npm run auth` and complete the normal interactive login in its dedicated Chrome profile. Do not export browser cookies to Hafize.
4. Start the proxy bound only to loopback, with a separate random proxy key:
   ```powershell
   $env:HOST = '127.0.0.1'
   $env:PROXY_API_KEY = '<generate-a-long-random-secret>'
   $env:REQUIRE_PROXY_API_KEY = '1'
   $env:NON_INTERACTIVE = '1'
   npm start
   ```
5. In the separate terminal that starts the *local* Hafize backend, set the four `HAFIZE_LOCAL_MODEL_*` variables above and set `HAFIZE_LOCAL_MODEL_API_KEY` to the same value as `PROXY_API_KEY`.
6. Restart local Hafize, then discover models via its existing local-provider model-list action. Select provider `local` and one of the IDs returned by the proxy.

Do not bind the proxy to `0.0.0.0`, expose port 9655 to the internet, put the DeepSeek auth file in the Hafize repository, or store DeepSeek session cookies/tokens in Hafize environment variables. Keep the upstream auth file on the local machine with restrictive file permissions. Use one account/session only; this integration does not add account rotation or retries to escape upstream throttling.

## Deployment boundary

**This provider cannot be used by the hosted Render instance to reach the owner's desktop.** `127.0.0.1` inside Render points to the Render service container. Hafize rejects `HAFIZE_LOCAL_MODEL_PROTOCOL=deepseek-web` when `RENDER_SERVICE_ID` is present. No public relay, reverse tunnel, browser-cookie forwarding, credential copy, or external account pool is introduced.

Run both the proxy and Hafize backend on the same trusted local machine. The existing default NVIDIA route remains unchanged. The local provider is opt-in and selected explicitly; it is not silently inserted into the production fallback pool.

## Current adapter limits

- Text-only chat messages; no image/audio/file inputs.
- Non-streaming requests only.
- Tool calls are not enabled on this local route. Hafize's router rejects local-provider calls that require tools.
- Per-request timeout and bounded JSON response handling are inherited from the existing local adapter.
- Only loopback base URLs are accepted; redirects are rejected; the API key is added server-side and is never returned by status output.
- Provider failure does not silently trigger a second account, a paid API, or a different provider.

## Trust and availability

DeepSeek Web may change or disable its undocumented endpoints, session rules or models. Its website controls the actual rate limits and access. A successful model discovery is not proof that a later inference will succeed, and a catalogue entry is not a promise of lifetime free access. Use this only where the account owner is permitted to access the web service this way and stop if the service returns an access, CAPTCHA, policy or rate-limit challenge.

No source proxy code, browser session, cookie, DeepSeek credential, or API token is copied into Hafize. Attribution is provided to the original author (ForgetMeAI) and the English maintainer/translator (Atharvotech) as stated in the upstream license; this integration is an adapter to its local interface, not a fork.
