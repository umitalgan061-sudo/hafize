# Research and storage resilience
- Shared process-local Upstash REST circuit across journal, conversation sync, avatar preferences, durable media/documents, and optional cloud schedule store. Explicit quota/auth/rate pressure pauses outbound attempts; no fake success, key rotation, billing change, or deletion. Recovery is a single real request after the pause. The quota cannot be restored locally.
- Browser sync respects its retry deadline even when activity or visibility changes. Local unsent changes remain queued.
- Research: overlapping long-paragraph chunks, distinct-term ranking, independent-domain-first selection with fill, bounded corpus includes every selected source, abort propagation, separate supporting/conflicting citations, summary derived from extracted citation-validated claims. Source IDs are checked, not factual entailment; no claim that model output is guaranteed true.
- Tests are offline mocks; live quota/hosted retrieval need independent evidence. No paid services or data migration.

Search and page extraction concurrency is limited to four, including abort propagation. Snippet-only findings have a lower heuristic confidence ceiling; a valid Redis result is required before clearing quota recovery.
