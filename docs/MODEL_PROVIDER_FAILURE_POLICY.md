# Model Provider Failure Policy

## NVIDIA NVCF function degradation

NVIDIA's hosted NIM API can return an HTTP 400 Problem Details response whose top-level `detail` contains:

`DEGRADED function cannot be invoked`

This status means the hosted function for that model cannot currently accept invocations. It is not equivalent to an invalid user request, an authentication failure, or a provider-wide outage.

The router recognizes this exact structured symptom in either:
- an NVCF Problem Details envelope (`type`, `title`, `status`, `detail`); or
- an OpenAI-style error envelope (`error.code`, `error.message`, or `error.detail`).

Only the explicit function-degraded signature is promoted to `function_degraded`. Other unclassified HTTP 400 responses remain terminal.

## Recovery behavior

When a routed chat request receives this signature:
1. The failing model is marked as temporarily degraded for two minutes.
2. The original messages, tool schemas, tool results and request intent are preserved.
3. The next configured candidate in the existing model chain is tried, subject to the shared model-call budget and the existing all-models-down probe limit.
4. The failure and fallback decision are logged using the model ID, HTTP status and safe classification only. The provider's raw detail, function ID, request body, user text and credentials are not logged.
5. After the cooldown expires, the model becomes eligible for normal lazy re-probing; no polling loop or extra paid service is introduced.

A second model failure is handled independently. A single model failure does not open the provider-wide circuit breaker.

## Safety boundaries

- Arbitrary HTTP 400 responses are not retried against another model.
- Authentication, authorization, policy, content-filter and malformed-request errors remain terminal unless a separate, explicit classifier is added with dedicated tests.
- User-selected model semantics and single-purpose image/audio/vision routing remain governed by the existing router policy.
- Fallback does not broaden tool permissions or change approval requirements.
- Model-call budgets remain the hard ceiling for all attempts.

## Evidence and test distinction

The router regression suite simulates NVCF Problem Details responses. A passing mock test proves the fallback decision and payload preservation; it does not prove that a live NVIDIA endpoint or a particular alternative model is currently healthy. Live provider validation and production deployment must be recorded separately.
