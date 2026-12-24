# OpenLapwing and the Open Free LLM API organization

Source organization: https://github.com/open-free-llm-api

## What Hafize adopts

1. The organization-wide awesome-freellm-apis status.json is imported as a provider metadata directory. The 2026-12-23 snapshot lists 23 providers and 302 advertised free models.
2. A scheduled GitHub workflow validates the fixed HTTPS source and opens a reviewable PR for updates. It never silently changes routing or enables new providers.
3. Existing pinned adapters remain the only executable routing authority. NVIDIA, Groq and OpenRouter are direct providers; the 13 opt-in fallback adapters remain separate.
4. OpenLapwing is supported as an optional local OpenAI-compatible text gateway. It is not embedded as a Render sidecar.

## OpenLapwing on the same machine

OpenLapwing documents its local gateway at 127.0.0.1:8399. Hafize uses its /v1/models and /v1/chat/completions endpoints:

    HAFIZE_LOCAL_MODEL_ENABLED=true
    HAFIZE_LOCAL_MODEL_PROTOCOL=openlapwing
    HAFIZE_LOCAL_MODEL_BASE_URL=http://127.0.0.1:8399/v1

Optional local bearer key: HAFIZE_LOCAL_MODEL_API_KEY. It remains server-side.

This mode uses Hafize chat UI Yerel provider. It is text-only. It does not import OpenLapwing MCP endpoints, media generation, Anthropic/Responses/Gemini protocol translation, coding-agent takeover, route management UI or analytics. Hafize tool calls stay disabled in local-provider mode.

Important topology constraint: Hafize backend and OpenLapwing must run on the same host/network namespace. Render sets RENDER_SERVICE_ID; Hafize rejects openlapwing protocol there because 127.0.0.1 points to the Render container, not the owner desktop. This release does not expose a tunnel or accept arbitrary non-loopback base URLs.

## Directory semantics and safety

- status.json is provider status/count metadata. Operational is the upstream snapshot state, not proof that a user API key works, an account has remaining quota, or usage is permanently free.
- free-llm-models/data/models.json is intentionally not used as the runtime routing source: its checked snapshot was dated 2026-10-18 and most entries were provider unknown.
- Providers with account-scoped native protocols, credits/promotions, no public API, or separate wire formats remain metadata-only until an adapter is separately implemented and tested.
- The refresh workflow only proposes a metadata PR. It never writes Render secrets, buys credits, changes provider order, or deploys new model IDs.
- HAFIZE_FREE_LLM_PROVIDERS and individual API keys remain opt-in. This change provisions no provider keys.