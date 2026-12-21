# AGENTS.md — Hafize repository guidance

These instructions apply to Codex and other coding agents working in this repository. They supplement, and never override, `HAFIZE_RULES.md`.

## Start here

Before changing files, read:

1. `HAFIZE_RULES.md` — binding development, security, cost, testing, merge, and release policy.
2. `README.md` — product scope and supported workflows.
3. `HAFIZE_MASTER_PLAN.md` — current priorities; do not repeat completed work.
4. The relevant sections of `HAFIZE_ARCHITECTURE.md`, `HAFIZE_HANDOVER.md`, `HAFIZE_KNOWN_ISSUES.md`, `HAFIZE_TEST_MATRIX.md`, and `HAFIZE_RELEASE_STATUS.md`.

Inspect the current `main` SHA, recent commits, open PRs, and relevant tests before coding. Do not overwrite or recreate work already present on another branch.

## Product and architecture

Hafize is a Turkish-first personal AI workspace. The repository already contains a first-party agent runtime, specialist delegation, tool calling, task lifecycle/checkpoints, personal memory, scheduled work, browser workflows, and provider routing. Extend those systems; do not create parallel orchestration or memory stacks without a demonstrated gap and an approved design.

Important source areas:

- `server.ts`: HTTP/runtime composition and agent orchestration entry points. Make narrowly scoped changes; avoid broad rewrites.
- `lib/`: typed backend modules, provider adapters, model routing, policies, storage, and tests.
- `public/typed/`: typed browser/UI modules.
- `browser-worker/`: separate browser-worker runtime with its own deployment and source fingerprint requirements.
- `mobile/`: Android application.
- `docs/`: architecture, API contracts, data models, security policies, and runbooks.
- `HAFIZE_*.md`: project-level plan, rules, handover, test matrix, progress, known issues, and release status.

Runtime requirements: Node.js `>=24.21.0`, TypeScript/ES modules. Do not add a package dependency unless the existing platform cannot meet a concrete requirement.

## Non-negotiable free-first policy

The owner requires Hafize to remain free to operate: do not add paid services, paid plans, paid model fallbacks, automatic top-ups, or usage that exceeds free provider quotas.

In particular:

- Do not call OpenAI Responses API, Agents API, Realtime API, hosted OpenAI tools, or OpenAI-hosted sandboxes. The only permitted OpenAI runtime path is the isolated Chat Completions adapter in `lib/openai-free-credit-fallback.ts`.
- The OpenAI adapter is a **last-resort fallback only**, after the configured dedicated/free OpenRouter/Groq/NVIDIA paths fail. It is not added to the NVIDIA model-ID chain because it uses a different provider endpoint.
- `OPENAI_API_KEY` alone must never activate the adapter. It must remain disabled unless all of the following are explicitly confirmed in the OpenAI billing dashboard and set as server-only flags: active unexpired promotional API grant, no API payment method, zero purchased API credits, no invoice/pay-as-you-go billing, and Auto Recharge OFF. The user must also manually set a positive grant amount and its expiry. These flags are operator attestations; the runtime cannot independently inspect billing state.
- The adapter must fail closed by default. Its local reserve estimate is deliberately 10x the published standard GPT-6 Luna token rates, the configured promotional amount is capped at USD 1, daily attempts default to 5, and output is capped at 1,024 tokens. A missing/expired grant, uncertain billing state, exhausted budget, rate limit, unsupported request, or provider error must fall back to no OpenAI call.
- Only plain-text chat and approved non-sensitive function calls may be sent. Do not send image/audio/video inputs, Gmail/Canva/connector or memory-tool requests, credential-bearing prompts, or unknown tool schemas through this adapter.
- Do not alter billing, payment methods, service tiers, credit purchases, Auto Recharge, or spending settings. Do not test live APIs in a way that can consume real credits; use mocks and deterministic fixtures.
- Do not place keys, tokens, secrets, OAuth credentials, or private keys in source, logs, docs, browser code, PR descriptions, or chat. Never read or disclose the key value.
- An API key existing in an external dashboard does not authorize the application to use it. Do not set the activation flags or enable the adapter in Render without explicit user approval and fresh confirmation of every zero-cost prerequisite.

## Codex and external agent tools

Codex is a development tool, not an additional production model provider. Use this file as persistent repository guidance when Codex opens the repository.

- Use a dedicated branch named `hafize/codex-*`; never work directly on `main`.
- Prefer one reviewable PR per coherent change.
- Read before editing; preserve unrelated work and existing user data.
- Never bypass branch protection, required CI, approvals, or repository policy.
- Do not merge until the required quality checks pass and the branch is current with `main`.
- Do not deploy by invoking an alternate path. Production release must use the repository's protected `.github/workflows/hafize-render-release.yml` process and its verification.
- Do not edit `.github/workflows/` unless the user explicitly requests a workflow change and the repository rules permit it.
- Do not claim a feature is live merely because its code is merged. Verify the live SHA and the required post-release checks.

## OpenAI platform feature decisions

The current owner policy is zero-cost, so apply these decisions:

- **Codex App/CLI:** useful for repository development. Follow `AGENTS.md`; this does not add a runtime dependency or call the OpenAI API from Hafize.
- **Responses API:** do not add or activate it under the current cost policy. If later approved, integrate it as an isolated, explicitly disabled-by-default adapter behind the existing provider contracts, with a hard kill switch and tests proving paid routes are unreachable by default.
- **Agents API / Agents SDK:** do not create a second agent runtime. Hafize already owns its orchestration, tools, delegation, task lifecycle, and persistence. Reconsider only for a measured capability gap and explicit paid-service approval.
- **Realtime / GPT-Live:** do not activate a metered voice provider under the free-only policy. Improve and test the existing voice path first.
- **Prompt caching:** where a provider supports prefix caching, keep stable system/developer instructions and static tool schemas before dynamic user-specific content; append conversation turns rather than rewriting the prefix. Do not send OpenAI-only cache parameters to Groq, NVIDIA, or other providers. Do not describe discounted cached tokens as free. Report a hit rate only when a provider supplies actual cache-usage counters.
- **Model upgrades:** never change the default model solely because a newer model is advertised. Compare Turkish quality, tool-call correctness, latency, failure rate, context limits, quota, and cost on the existing evaluation suites first.

## Testing and quality

Use the narrowest relevant tests first, then the repository's required quality gates as appropriate:

- `npm run typecheck`
- `npm run check:modern`
- `npm test` / `npm run check` for the full regression suite when required
- `npm run build`
- Relevant focused `node scripts/test-*.mjs` and Vitest tests
- CI checks required by `HAFIZE_RULES.md`

Do not remove, skip, quarantine, or weaken tests to obtain a green result. Document tests that could not be run and why. Test quota failures with mocks, never by spending real credits.

## Security and data safety

Preserve authentication, CSRF, ownership, approval tickets, allowlists, rate limits, budget guards, and fail-closed behavior. Never read or disclose secret values. Never delete user data, memory, database contents, backups, or project configuration as part of routine development. Do not weaken a security or cost boundary to make a demo pass.

## Completion report

For each change, report:

- What changed and which files changed.
- Why the change fits the current architecture.
- Tests run and exact results.
- PR number and merge status, if applicable.
- Live deployment SHA and post-release checks only when actually verified.
- Any uncompleted work or user action still required.
