# Hafize free-first provider capacity

## Active implementation
- Existing Groq account: GPT-OSS 120B / 20B, Qwen 3.8 27B preview as an independently verified candidate. Qwen needs correct native tool call AND correct synthetic tool-result followup before use.
- Central per-process Groq chat-completion admission across chat, agents, and both benchmark paths. Models are explicitly allowlisted. No paid service tier or new account is provisioned.
- Conservative per-model rolling limits: 24 requests/min, 7000 estimated tokens/min, 800 requests/day, 160000 estimated tokens/day; agent/probe paths reserve interactive capacity on GPT-OSS. Live response headers can impose lower limits; 429 respects Retry-After. Five concurrent upstream streams, with one reserved interactive slot.
- Existing NVIDIA routing, vision, exact-model code review and mutation journal are unchanged.
- See /api/health freeGroqBudget and groqAgent fields. Counters are local to the process and reset on deployment; estimates are not invoice-grade usage, account-level usage by other clients is not included. Provider response headers remain authoritative. Free caps are application policy, not verification of billing status; use a genuinely free Groq account and confirm billing settings. No automatic upgrade.

## Further providers
Gemini free tier has model-specific limits and different data handling from paid tier; do not automatically send private repository, connector or chat history to a new provider. Cerebras trial credits are not a guaranteed perpetual free service. OpenRouter :free variants have a small free daily allowance; an eventual opt-in connector should explicitly allowlist zero-cost routes, check price and model identity, and never permit paid fallback. New provider keys and free account eligibility must be verified independently. No new key or paid capacity was created in this change.

## Verification
Tests cover shared quotas across lanes, concurrent response body lifetime, provider header cooldown, and positive and negative Qwen followup. Actual startup probes and production health must be checked after deployment. Synthetic correctness is not proof of general semantic quality. The 45-agent simulation does not establish 45 simultaneous paid/free upstream requests. Existing durable GitHub job recovery is preserved; generic non-GitHub persistence is not implemented here.
