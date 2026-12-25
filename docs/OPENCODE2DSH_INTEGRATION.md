# opencode2dsh design integration

Reviewed source: [FishBottle7/opencode2dsh](https://github.com/FishBottle7/opencode2dsh), MIT license, default branch `master`, plugin release `0.3.14` at the review snapshot.

## Compatibility decision

The published package is a **DeepSeek Harness (DSH) LlmAdapter**, not a provider-neutral Node library. It depends on DSH/Cordis contracts and `@earendil-works/pi-ai`; Hafize has a different HTTP, model-router, tool-authorization and task runtime. Installing the package directly would not register a working Hafize provider and would add an unused DSH dependency tree.

The project’s most reusable, provider-neutral feature is its model metadata pipeline: context/output limits, input modalities, reasoning support and effort options, tool-call support, structured-output support and lifecycle status. Hafize now reads those facts from the public models.dev v1 catalog through its own adapter.

## What Hafize added

- `lib/model-metadata-catalog.ts`: bounded, read-only models.dev reader.
- `lib/model-catalog.ts`: optional exact-ID enrichment for the existing NVIDIA model inventory.
- `lib/model-lab.ts`: displays context window, output cap, input modalities, reasoning options, tool-call capability and lifecycle.
- `server.ts`: wires the reader into the existing owner-authorized **Model kataloğu** command.
- Regression tests cover schema parsing, provider-scoped aliases, stale fallback, request deduplication, size limits, cancellation and the inventory display.

The reader is lazy: it performs no metadata request at server startup. It refreshes only when the authenticated owner explicitly opens the model inventory. Successful metadata is cached for 24 hours. A failed refresh retains the last good snapshot; requests time out after eight seconds and responses are capped at 12 MiB.

## Non-authoritative data boundary

The metadata reader deliberately does **not** read or expose model prices. It does not infer that a model is free, authorized, available from a configured API key, or safe for production tool use. It does not add catalog models to the model picker, expand the configured model chain, or automatically select a model. Actual access and agent/tool capability continue to come from Hafize’s own provider configuration and synthetic/live test evidence.

## Explicit exclusions

The following `opencode2dsh` mechanisms are not copied into Hafize:

- OpenCode Zen anonymous access using the literal `Bearer public`.
- OpenCode CLI-identical user-agent, session, request or project headers used to resemble the official CLI.
- Egress/IP-pool rotation to extend an anonymous upstream quota.
- The optional local delegation that copies a user's OpenCode credential into a managed process on another runtime.
- DSH-specific adapter registration and its sidecar process.

These mechanisms are not necessary for the metadata feature. Hafize's existing OpenCode Zen adapter remains the server-side, explicitly configured API-key integration; this change adds no credentials, paid provider, process, binary or dependency.

## License and attribution

The source project declares MIT. This integration is an independent implementation of the public metadata schema and cache behavior; no source file or code block was copied. The project is credited as the design reference for the metadata-driven inventory.