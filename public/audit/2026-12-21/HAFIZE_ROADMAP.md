# Hafize — Önceliklendirilmiş Geliştirme Yol Haritası

**Tarih:** 21 Aralık 2026  
**İlke:** Ücretsiz kullanım önceliği, kota aşımı yok, veri silme yok, güvenlik gevşetme yok, deploy öncesi doğrulama.

Tahmini eforlar mühendislik iş yükü aralığıdır; takvim sözü değildir. “Ücretsiz” ifadesi mevcut ücretsiz servis kotasının yeterli olduğu anlamına gelmez; quota dashboard ayrıca izlenmelidir.

## P0 — Kritik arıza ve üretim güvenilirliği

| İş | Bağımlılık | Tahmini efor | Teknik risk | Kabul kriteri |
|---|---|---:|---|---|
| Render live SHA/health/deploy receipt doğrulaması | Render workspace, service IDs, owner access | 0,5–1 gün | Düşük | deployed SHA, live/ready health, frontend/worker SHA ve timestamp aynı receipt'te; bilinmeyen “unknown”. |
| Upstash outage + owner session recovery planı | Session/Redis path, security review | 2–4 gün | Yüksek | Redis 429/5xx sırasında owner re-auth güvenli, unauthorized access yok, dashboard açık hata verir. |
| Ephemeral SQLite backup/restore drill | Encrypted backup, isolated test copy | 2–3 gün | Yüksek | Restore test kopyasında row/checksum/tombstone integrity; production DB'ye müdahale yok. |
| 04.00 maintenance reliability | GH Actions cron, schedule worker, run ledger | 2–3 gün | Orta-yüksek | 30 günlük run schedule lateness p95; 60 dk gecikme uyarısı; idempotent missed run policy. |
| Live error/health observability | Telemetry, Render logs/metrics | 1–2 gün | Orta | error rate, provider health, memory coverage, quota, task failures dashboard. |

## P1 — Mevcut özellikleri gerçekten çalışır hale getirme

| İş | Bağımlılık | Tahmini efor | Teknik risk | Kabul kriteri |
|---|---|---:|---|---|
| Memory coverage + safe reindex CLI/admin | Owner session, backup, embedding status | 2–4 gün | Orta | total/indexed/pending/FTS ayrı; 10+ locked recall tests; no destructive writes. |
| Provider live probe & cost-aware router evaluation | Operator provider credentials, budget caps | 2–4 gün | Orta | Per-provider result/latency/status; mock by default; real probes owner-triggered and quota bounded. |
| 2-agent real model acceptance | Provider access, agent run ledger | 2–3 gün | Yüksek | 2 agents each return models[]; merged result references both; failure and retry proven. |
| Orchestrator restart/resume acceptance | Durable state and worker | 2–4 gün | Yüksek | Task survives app process restart; uncertain writes never replay; exact idempotency receipts. |
| Browser gerçek LLM+Chromium flow | Local companion/worker, model session | 3–5 gün | Yüksek | 5-step scripted public test site run; DOM proof, source trace, no SSRF; form action asks approval. |
| Hafize GitHub App integration proof | Installation/token scopes, repo allowlist | 2–3 gün | Orta-yüksek | Read vs write scopes tested; protected main; commit/PR/CI/release receipts. |
| 0/12 and user/assistant identity trace | Memory owner hash, metadata-only diagnostic | 1–2 gün | Orta | No plaintext dump; 7 vs 12 and wrong identity root cause with evidence. |

## P2 — İleri temel asistan yetenekleri

| İş | Bağımlılık | Tahmini efor | Teknik risk | Kabul kriteri |
|---|---|---:|---|---|
| Hey Hafize wake word | Licensed data, device test, on-device model | 5–10 gün + data collection | Yüksek | False activation/hour and miss rate thresholds; offline inference. |
| Full-duplex/barge-in voice | iOS/Android device and ASR/TTS | 4–7 gün | Yüksek | 20 real utterances, interrupt success, p50/p95 time-to-first-audio. |
| Camera + audio synchronized understanding | User consent, vision/ASR models | 4–8 gün | Yüksek | Timestamp aligned multimodal session; privacy retention rules; low-light tests. |
| Turkish intent ≥95 | Independent locked dataset | 3–6 gün | Orta | New held-out set overall ≥95%, no leakage, critical action false positive under threshold. |
| Browser DOM intelligence | DOM snapshots, accessibility tree, network guard | 4–7 gün | Yüksek | Correct target selection and screenshot proof; form submission requires approval. |
| Connector permission center | OAuth scopes/connector policies | 3–5 gün | Orta | Per connector access/actions shown and revocation tested. |

## P3 — İleri otonomi ve verim

| İş | Bağımlılık | Tahmini efor | Teknik risk | Kabul kriteri |
|---|---|---:|---|---|
| LSP integration | JSON-RPC bridge, process sandbox | 4–8 gün | Yüksek | Go-to-definition/rename tests on TypeScript + Python projects. |
| DAP interactive debugger | Process runner, approval and sandbox | 5–8 gün | Yüksek | Breakpoints, inspect locals, terminate and timeout tests. |
| Durable independent worker queue | Persistent queue/worker and quota ledger | 5–10 gün | Çok yüksek | Resume across Render restart with no duplicated side-effects. |
| Model quality recommender | Eval dataset + telemetry | 3–6 gün | Orta | Dynamic lane uses quality/latency/cost scores; drift alerts; no invented performance. |
| Personal workflow autopilot | Calendar/Gmail/connector scopes, approvals | 4–8 gün | Yüksek | Only approved actions, full event audit, undo or compensation where possible. |

## Zorunlu yayın kapısı

1. Plan and risk review.
2. Branch/PR and exact diff.
3. Unit + integration + E2E + security tests.
4. Required CI checks on exact head SHA.
5. Review/merge only when mergeable and green.
6. Deploy workflow only for approved/main commit.
7. Production `/release.json`, health and smoke checks.
8. Rollback receipt and restore plan.
9. Report only the facts: branch, PR, commit, CI, merge, deployment, live SHA.

## Ücretsiz kalma ilkesi

- NVIDIA/Groq/OpenRouter free route quotas measured; no background probes without budget.
- OpenAI fallback stays disabled unless every zero-cost promotional credit and no-payment prerequisite is verified in the billing dashboard; never enable via API key alone.
- No paid services, plan upgrades, paid GPU, or quota overflow.
- If all free providers unavailable, Hafize should explain outage rather than silently use paid route.
- Upstash quota budget must be visible, and background work paused before it reaches its cap.

## Son karar

Önce yeni özellik eklemek değil, mevcut özelliklerin canlı kabulünü tamamlamak gerekir. İlk büyük kazanım, Hafize'nin kendi health, provider, memory, agent and task receipts to prove exactly what worked. Then add wake word, full-duplex voice and broader browser control.