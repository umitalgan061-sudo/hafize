# Voice streaming ASR: current Hafize path and feasibility

**Checked:** 28 December 2026  
**Scope:** Architecture research only. No new provider, secret, subscription, or infrastructure was created.

## Current Hafize implementation

The current browser adapter in `public/typed/nim-voice.ts` calls the authenticated Hafize route `/api/nim-specialists/transcribe`. The server-side `lib/nim-specialists.ts` validates a complete PCM WAV and sends it as multipart form data to `POST /v1/audio/transcriptions`. It returns one final text response. This is a batch/offline request, not a streaming connection.

The adapter's `NimRecognition` exposes `interimResults = false` and emits one final transcript after its captured utterance has been uploaded and transcribed. Consequently, the new early barge-in gate can react to browser SpeechRecognition interim results, but it cannot manufacture interim text for this NIM batch path. With batch NIM selected, stopping playback still waits for its final transcript; the existing tap-to-interrupt path remains available.

## What NVIDIA documents now

NVIDIA Speech NIM documents three ASR interfaces: offline HTTP REST, streaming gRPC, and a Realtime WebSocket API. The REST `POST /v1/audio/transcriptions` route uploads the complete file and returns a single response; it does not return partial transcripts.

NVIDIA also documents:
- **Parakeet 1.1B RNNT Multilingual** supports streaming speech recognition and lists Turkish (`tr-TR`) under the default model type.
- **Nemotron ASR Streaming** is streaming-only; it does not support the offline `/v1/audio/transcriptions` endpoint.
- The WebSocket flow starts with a backend-created transcription session. The server may mint a short-lived client secret; the long-lived mint key must stay server-side.
- The ASR NIM support matrix requires an NVIDIA GPU with compute capability 8.0 or higher and at least 16 GB VRAM. The matrix marks Parakeet 1.1B RNNT Multilingual as not supported on WSL2.

Official references:
- [ASR API overview and available interfaces](https://docs.nvidia.com/nim/speech/26.11.0/reference/api-references/asr/index.html)
- [Realtime WebSocket API and ephemeral session authentication](https://docs.nvidia.com/nim/speech/26.11.0/reference/api-references/asr/realtime-asr.html)
- [Parakeet RNNT language support and ASR hardware matrix](https://docs.nvidia.com/nim/speech/latest/reference/support-matrix/asr.html)
- [Nemotron ASR Streaming deployment and streaming-only limitation](https://docs.nvidia.com/nim/speech/latest/asr/deploy-asr-models/nemotron-asr-streaming.html)

## Integration decision

A URL-only change to `HAFIZE_NIM_ASR_URL` is not sufficient. A compatible deployment must expose the streaming model profile and the Realtime WebSocket or gRPC protocol, and Hafize needs a backend session-broker route that mints short-lived credentials without exposing a long-lived secret to the browser. The current `createNimSpecialists` contract has only batch transcription and no realtime session/mint route.

No such zero-cost streaming endpoint or compatible deployed model profile was verified in the current Hafize configuration during this change. A self-hosted NIM container may avoid per-request hosted inference charges, but still requires a supported GPU host and its operating cost; it must not be described as free merely because the model is downloadable. For these reasons, this PR does **not** switch the current adapter to a guessed WebSocket path, add an unverified endpoint, or change provider routing.

## Safe current behavior

- Browser SpeechRecognition interim results are used where available; the stable evidence gate can silence desktop TTS before the final utterance arrives.
- Interim text is never sent to the assistant. The finalized transcript is still required to create the user turn.
- The existing NIM batch endpoint remains unchanged and is not called streaming.
- On the NIM batch path, early interim barge-in remains unavailable until a real streaming NIM endpoint has been deployed and verified.
- Android/iPhone audio-session behavior remains on its current tested fallback; no full-duplex mode is enabled by this research.

## Production licensing and browser limits — rechecked 28 December 2026

The NVIDIA Developer Program FAQ distinguishes free prototyping access from production use:
- Hosted NIM API endpoints are free for prototyping.
- Downloadable NIM microservices are available for research, application development and experimentation.
- NVIDIA defines production to include non-testing activity serving real end users and states that production use requires an NVIDIA AI Enterprise license.

Therefore a hosted Realtime ASR endpoint must **not** be wired into Hafize's live production path on the assumption that its developer access is permanently free. A self-hosted container is not automatically free to operate either: a compatible GPU host, power/availability and deployment maintenance still have costs, and the developer-program grant is research/development/testing access rather than a production license.

The current decision remains:
- keep NIM batch transcription as batch;
- do not poll or repeatedly upload partial WAVs to imitate streaming;
- do not expose a long-lived NIM mint key to the browser;
- only revisit Realtime WebSocket after a documented production-use entitlement and a continuously available, supported host have been independently established.

## Capture and echo diagnostics

The NIM microphone request asks for echoCancellation, noiseSuppression and autoGainControl, but requested constraints are not proof that the browser applied them. NimCaptureSession.getAudioDiagnostics() now separates:
- requested processing flags;
- browser-reported supported constraints;
- MediaStreamTrack.getSettings() applied values;
- track readiness and enabled state.

The active voice-mode capture publishes these sanitized fields through the local hafize:voice-capture-diagnostics event. Device identifiers and raw audio are deliberately excluded. An applied echoCancellation: true value is still only browser-reported configuration; acoustic efficacy requires a real speaker-to-microphone loopback measurement on each physical device.

The NIM batch endpoint gate is an **energy-based endpoint detector**, not a neural VAD. It now uses a bounded preroll, an onset confirmation rule, separate start/continuation thresholds (hysteresis), and a longer/adaptive silence hangover to reduce transient activation and mid-clause truncation. It cannot infer whether a silent pause is semantically complete; pauses longer than its bounded hangover can still end a batch utterance. Browser SpeechRecognition remains the only current route that can provide interim transcript hypotheses before finalization.

## Current browser API boundary

SpeechRecognition and its interim/continuous controls are not uniformly available across browsers. navigator.audioSession is limited/experimental and is guarded by feature detection. echoCancellation is a best-effort capture constraint; the implementation does not claim that requesting or reading it proves acoustic cancellation. Android and iPhone remain on the existing safe half-duplex fallback until per-device physical tests demonstrate reliable simultaneous microphone capture, playback, interruption and echo rejection.

Official references checked:
- [NVIDIA NIM General FAQ — Developer Program and production definitions](https://docs.api.nvidia.com/nim/docs/product)
- [NVIDIA ASR support matrix](https://docs.nvidia.com/nim/speech/latest/reference/support-matrix/asr.html)
- [NVIDIA Realtime ASR API](https://docs.nvidia.com/nim/speech/26.10.0/reference/api-references/asr/realtime-asr.html)
- [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)
- [MDN AudioSession](https://developer.mozilla.org/en-US/docs/Web/API/AudioSession)
- [MDN echoCancellation constraint](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints/echoCancellation)
