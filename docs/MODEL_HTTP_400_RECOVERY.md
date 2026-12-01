
# Model HTTP 400 compatibility recovery

A provider's HTTP 400 response used to end the whole model chain. This change recognizes only explicit structured compatibility error codes from bounded diagnostics. A context limit or unsupported tool schema can try another configured model without deleting messages or tools. Explicit rejection of optional streaming usage metadata can retry without that metadata. At most two compatibility retries per routed request; voice and exact/specialized model routing remain unchanged. Unclassified, malformed, policy and authorization errors are terminal. Request-specific rejection does not globally penalize a model. Raw diagnostics are not logged. No tool execution is retried by this router.

Test with `npx vitest run lib/model-router.test.ts`. A real authenticated agent task and provider diagnostic are required to establish whether the December 1 failure matches these categories; this change does not claim that unknown HTTP 400 errors are fixed.
