# Hafize NVIDIA multi-model orchestration inventory

**Updated:** 28 December 2026  
**Scope:** Shared model identity, capability classification, and existing production-route inventory.  
**Cost rule:** Free endpoints only. Catalog badges and model-card claims are not proof of a working free endpoint.

## What is already in the runtime

The production NVIDIA chat chain is already configured as:

1. `nvidia/nemotron-3-ultra-550b-a55b`
2. `z-ai/glm-5.3-flash`
3. `nvidia/nemotron-3.5-lightning-30b-a3b`
4. `nvidia/nemotron-3.5-bolt-e4b`
5. `stepfun-ai/step-5-preview`
6. `minimaxai/minimax-m3.1-flash`

The router already applies cooldowns, provider-wide authentication quarantine, first-response timeouts, rate-limit handling, a bounded outage probe, a quick/no-tool lane, and measured task preferences from the model laboratory. The default chain remains intentionally explicit; the NVIDIA discovery catalog is not auto-promoted into production.

## Model roles and promotion policy

| Model | Role | Production policy |
| --- | --- | --- |
| Nemotron 3 Ultra 550B A55B | General reasoning and complex agent work | In default chat chain |
| GLM-5.3-Flash | Reasoning, coding and tool workflow candidate | In default chat chain |
| Nemotron 3.5 Lightning 30B A3B | Quick chat and light agent work | In default chat chain |
| Nemotron 3.5 Bolt E4B | Compact quick agent candidate | In default chat chain |
| Step 5 Preview | Advanced reasoning and coding candidate | In default chat chain |
| MiniMax M3.1 Flash | Coding and computer-use agent candidate | In default chat chain |
| Kimi K3.1 Pro | Reasoning/coding laboratory candidate | Not in the fixed default chain; router may rank it only after fresh Turkish, reasoning, coding and synthetic tool-follow-up evidence passes |
| Nemotron Super VL 120B A12B | Vision, image, video and document specialist | Specialist route; do not treat as a generic text fallback |
| Nemotron Nano Omni 30B A3B | Audio/image/video understanding specialist | Lab/specialist route; current profile strips tool declarations because hosted tool-call compatibility is not established |
| Qwen4-35B-A3B | Vision-language chat candidate | Identity and capabilities are cataloged; not enabled because a free NVIDIA hosted endpoint is not verified |
| Nemotron embedding/reranking models | Retrieval and ranking | Specialist endpoints only; never send as chat-completion models |
| Nemotron OCR / ASR / TTS models | Document and speech processing | Require their documented task-specific endpoint or a separately verified compatible host |

## Changes in this package

- Adds shared constants for Kimi, Step 5, MiniMax, Nemotron Bolt, Nano Omni and Qwen4 to `lib/model-ids.ts`.
- Reuses the shared Kimi and Nano Omni identifiers in the model-lab request profile.
- Replaces repeated literal IDs in the production chat chain with the shared constants without changing the chain order.
- Classifies Qwen4-35B-A3B as chat + vision for catalog metadata. This classification does not enable an endpoint, declare it free, add it to the default chain, or override provider access checks.
- Adds regression tests for the chain membership and the Kimi/Nano Omni promotion gates.

## Safety and billing

- No NVIDIA key value was read, changed, or written to the repository.
- No Render environment variable or secret was changed by this package.
- No paid endpoint, partner endpoint, GPU, subscription, database or dependency was added.
- Kimi stays outside the fixed default chain. It is an eligible extra candidate, but automatic routing requires fresh successful Turkish, reasoning, coding and synthetic tool-follow-up evidence; a one-shot chat probe alone is insufficient. If those probes fail or expire, the existing default chain remains unchanged.
- Qwen4 stays out of the production chain until a free, working hosted endpoint is independently verified.
- Image, audio, video, OCR, embedding, reranking, ASR and TTS models are not interchangeable with text chat models.

## Verification limits

This document records repository configuration and code-level gates, not live provider benchmark results. Live model timing, Turkish quality, audio quality, tool-call follow-up, and per-model free quota must be measured only through the existing bounded model-lab workflow with a server-side NVIDIA key. No real quota-consuming provider probe is represented as having run in this change.
