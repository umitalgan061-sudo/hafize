# Hafize FreeLLM API provider pool

Source catalog: https://github.com/open-free-llm-api/awesome-freellm-apis
Catalog snapshot reviewed: 2026-12-23 (MIT). The README and STATUS.md disagree on provider/model totals, so Hafize uses a small explicit adapter catalog rather than importing every row.

## What was added

Hafize can use a server-side fallback pool of 13 additional OpenAI Chat Completions-compatible providers: ModelScope, OpenCode Zen, Kilo Code, LLM7.io, OVHcloud AI Endpoints, Agnes AI, Gonka Broker, Z AI, Chutes.ai, Glhf.chat, SiliconFlow, Ollama Cloud and Google AI Studio.

The pool is off by default. A provider is eligible only when its ID is explicitly listed in HAFIZE_FREE_LLM_PROVIDERS, its dedicated server API key exists, its model matches one of the exact free model IDs in the reviewed snapshot, and the request is ordinary text streaming without tools or multimodal content.

Provider base URLs are pinned in source. No arbitrary URL, custom proxy, redirect or user-supplied model ID is accepted. Secrets never enter browser code or health output.

## Provider IDs, defaults and secret names

- modelscope — deepseek-ai/DeepSeek-V4.1-Flash — HAFIZE_FREE_LLM_MODELSCOPE_API_KEY
- opencode-zen — mimo-v2.6-flash-free — HAFIZE_FREE_LLM_OPENCODE_ZEN_API_KEY
- kilo-code — recursive/flint-v1.0:free — HAFIZE_FREE_LLM_KILO_CODE_API_KEY
- llm7 — DeepSeek-V4-Flash-0731 — HAFIZE_FREE_LLM_LLM7_API_KEY
- ovhcloud — qwen3.8-27b — HAFIZE_FREE_LLM_OVHCLOUD_API_KEY
- agnes-ai — agnes-3.0-flash — HAFIZE_FREE_LLM_AGNES_AI_API_KEY
- gonka-broker — MiniMaxAI/MiniMax-M2.7 — HAFIZE_FREE_LLM_GONKA_BROKER_API_KEY
- z-ai — glm-4.7-flash — HAFIZE_FREE_LLM_Z_AI_API_KEY
- chutes-ai — meta-llama/Meta-Llama-3.1-70B-Instruct — HAFIZE_FREE_LLM_CHUTES_AI_API_KEY
- glhf-chat — meta-llama/Meta-Llama-3.1-70B-Instruct — HAFIZE_FREE_LLM_GLHF_CHAT_API_KEY
- siliconflow — tencent/Hunyuan-MT-7B — HAFIZE_FREE_LLM_SILICONFLOW_API_KEY
- ollama-cloud — minimax-m3 — HAFIZE_FREE_LLM_OLLAMA_CLOUD_API_KEY
- google-gemini — gemini-3.8-flash — HAFIZE_FREE_LLM_GOOGLE_GEMINI_API_KEY

Optional HAFIZE_FREE_LLM_<PROFILE>_MODEL overrides are accepted only when they exactly match that provider's free catalog allowlist. The comma-separated provider selector controls which adapters are active. Example after keys and terms have been checked:

    HAFIZE_FREE_LLM_PROVIDERS=opencode-zen,llm7,modelscope
    HAFIZE_FREE_LLM_OPENCODE_ZEN_API_KEY=...
    HAFIZE_FREE_LLM_LLM7_API_KEY=...
    HAFIZE_FREE_LLM_MODELSCOPE_API_KEY=...

## Failover and privacy rules

- Existing NVIDIA, Groq, OpenRouter and dedicated-provider paths remain ahead of this pool.
- The pool is tried only after retryable provider failure, never for voice, tools or multimodal input.
- At most three providers are attempted per turn; there is one in-flight request per provider.
- Conservative in-process RPM and rolling 24-hour caps prevent retry loops from draining free quota. These are safety caps, not provider-published entitlements; they reset on process restart and are not a shared multi-instance ledger.
- Retry-After is respected for 429. 401/403 quarantine a credential, 402 cools down quota exhaustion, 404/410 quarantine a missing model, and 5xx/network/timeouts cool down a failing endpoint.
- 400/422 and other non-retryable errors stop the pool instead of copying the same content to more providers.
- Prompts, messages, keys and raw upstream error bodies are never written to telemetry. Health output reports only provider ID, selected model, counts and status.
- Output is capped at 768 tokens. Agent/tool execution remains on existing verified provider routes. This pool does not claim new providers can safely execute tools.

## Exclusions and caveats

The source catalog also contains protocols that need separate adapters or have credit-backed billing. This version excludes Perch AI and Cline (not general public APIs), Aion Labs and Cohere v2 (separate protocols), Cloudflare Workers AI (account-scoped native endpoint), and credit-based Mistral/xAI offers.

Catalog availability is not a lifetime guarantee. Hafize does not create accounts or purchase credits. Confirm the current free quota and terms in each provider console before entering its key in Render. No new provider keys were supplied or installed by this code change.

## Health

GET /api/health now includes freeLlmProviderPool with secret-free configuration and runtime counters. It remains disabled until provider IDs and corresponding server keys are configured.
