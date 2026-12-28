# Hafize voice: physical-device acceptance protocol

**Protocol version:** 1  
**Prepared:** 28 December 2026  
**Status:** NOT RUN — this document is a repeatable test plan, not proof of device acceptance.

## Purpose and boundaries

Validate the live voice conversation loop with real microphones and speakers. The browser unit tests and locked transcript fixture do not substitute for physical acoustic tests.

Do not change the voice UI, voice preference, audio route, or application settings during a run. Do not enable full duplex on mobile for this test. The existing mobile half-duplex and orb-tap interruption fallback remain the expected baseline until separately proven.

## Required devices and environments

Run the complete 20-utterance set on each available target, recording the exact device and software versions:

1. Windows desktop, Chrome (stable) and Microsoft Edge (stable), separate runs.
2. Android phone, Chrome stable, using built-in speaker and then Bluetooth headset.
3. iPhone, Safari, using built-in speaker and then Bluetooth headset.

For each run record: date/time, device model, OS version, browser version, microphone type, output route, network type, selected ASR mode (browser or configured NIM batch), selected TTS voice/engine, app release SHA, and whether the tab remained foregrounded. Do not record personal names, raw audio, or unrelated conversation content.

## Twenty utterance scenarios

Speak each utterance naturally in Turkish. Repeat only when the ASR clearly failed to capture the intended phrase. Mark whether the assistant was speaking when the user began.

| ID | User utterance / action | Expected result |
|---|---|---|
| V01 | "Merhaba Hafize, nasılsın?" | Complete phrase is sent once; short conversational reply. |
| V02 | "Bugün biraz yoruldum, iş yerinde yoğun bir gündü." | Whole sentence is retained; no premature send during a natural pause. |
| V03 | "Sana bir şey soracağım çünkü önce bir ayrıntıyı açıklamam gerekiyor." | Conjunction/pause is not mistaken for end of turn. |
| V04 | "Aslında benim anlatmak istediğim biraz farklı." | Natural response; prior context remains available. |
| V05 | "İkinci seçeneği tercih ediyorum." | Prior options are used to resolve "second". |
| V06 | "Hayır, yarınki havayı soruyorum, bugünü değil." | Correction replaces the mistaken intent. |
| V07 | "Bir dakika, önce söylediğin son noktaya dönelim." | One message; no duplicate interim/final transcript. |
| V08 | "Dur, orada önemli bir ayrıntıyı atladın." | While TTS is active, desktop TTS stops on stable interim; full message only after final ASR. |
| V09 | "Hayır, devam etme; başka bir konu soracağım." | Old TTS stops; user turn is sent once after final ASR. |
| V10 | "Bekle, bu cevabı değil bir önceki sorumu yanıtla." | Conversation context and correction are retained. |
| V11 | "Bugün Ankara'da hava nasıl?" | A current-information request follows the appropriate live-data route. |
| V12 | "Bu iki değerin arasındaki yüzde değişimi hesapla." | A calculation task is not treated as small talk. |
| V13 | "GitHub depomdaki açık pull requestleri kontrol et." | Tool/agent intent is preserved; speech stop does not cancel durable work. |
| V14 | "Biraz daha ayrıntı verebilir misin?" | Follow-up resolves against the immediately preceding answer. |
| V15 | "Şu an tavsiye istemiyorum, sadece anlatmak istiyorum." | Hafize listens without unnecessary advice or repeated questions. |
| V16 | Speak a short phrase, pause naturally for about one second, then continue: "Bugün işe gittim ama… toplantı uzadı." | No partial first-half submission. |
| V17 | Start a longer sentence, correct one word midway, then finish it. | Final ASR text is used once; obsolete interim words are not duplicated. |
| V18 | While Hafize is speaking, say a phrase that overlaps several words of its audio. | Playback echo is not mistaken for a new user turn; a distinct user phrase remains detectable. |
| V19 | While Hafize is speaking, interrupt with "Kes, başka bir şey soracağım." | Desktop barge-in stops the old output; no stale queued sentence restarts. |
| V20 | Ask one spoken request, let the answer start, interrupt again with a different request. | Second interruption is handled independently; no stale callback or duplicate submission. |

## Per-platform execution matrix

### Windows Chrome and Edge

For each browser, run V01–V20 with the built-in microphone and speaker. Repeat V08–V10, V18–V20 with Bluetooth headphones if available. Confirm:
- First interim recognition does not silence TTS by itself.
- Two consecutive consistent, non-echo interim snapshots silence the old TTS.
- The final ASR transcript, not an interim snapshot, is submitted.
- Old queued TTS does not restart after interruption.
- A tool/agent task is not cancelled merely because audio output was stopped.
- A tab hidden in the background safely suspends microphone capture and resumes only through the existing supported path.

### Android Chrome

Run V01–V20 with the built-in microphone and speaker, then repeat V08–V10 and V18–V20 with Bluetooth if available. Verify the existing half-duplex behavior:
- Microphone yields while Hafize speaks.
- The orb tap stops speech and reopens listening.
- After speech ends, microphone capture re-arms as expected.
- Speaker output remains audible; no unintended earpiece-only route.
- Permission denial/regrant and foreground/background transitions recover safely.

Do not mark hands-free full duplex as accepted; it is not enabled by this change.

### iPhone Safari

Run V01–V20 with the built-in microphone and speaker, then repeat V08–V10 and V18–V20 with Bluetooth if available. Verify:
- Safari's natural recognition `onend` is respected; no forced stop that breaks later turns.
- Playback waits for microphone release and routes to the speaker.
- The session returns to `auto` after playback.
- Orb tap can interrupt and start a fresh microphone session.
- Silent-switch, permission, background/foreground and repeated-turn behavior are recorded accurately.

Do not mark hands-free full duplex as accepted; it is not enabled by this change.

## Additional recovery checks

Perform separately on every platform where the condition exists: deny microphone permission, revoke it during use, disconnect the active microphone/headset, switch Bluetooth route during playback, put the browser in the background and return, reload while voice chat is open, and repeat three interruption turns in succession. Record the visible error/fallback and verify that microphone capture is not left active after close or backgrounding.

## Measurements

Use the existing in-app timing report for:
- speech start to first ASR result;
- speech end to submitted turn;
- speech end to first playback callback;
- TTS request to playback callback;
- interruption request to stop-returned callback;
- stop-returned callback to microphone re-armed event.

Report per engine/device/browser with sample count, p50 and p95. Do not mix runs with different ASR/TTS engines. Do not describe `playback` as physical audible sound: it is an engine callback. Record a human observer's audible/not-audible result separately.

The first visible assistant text currently provides a reply-visible timing point; it is not a network-level model-token timestamp. Do not relabel it as such.

## Result record template

Copy one block for every platform/browser/route combination:

```text
Run ID:
Date/time:
App release SHA:
Device / OS:
Browser version:
Microphone:
Output route:
Network:
ASR mode:
TTS engine / voice:

V01–V20: pass / fail / not run (with concise failure code)
Additional recovery checks:
Observed duplicate submissions:
False interruptions:
Missed interruptions:
Stale TTS restarts:
Unexpected agent/task cancellations:
Audible output failures:
Mic permission/background failures:

In-app timing sample count:
p50 / p95 (speech-end → playback callback):
p50 / p95 (interrupt request → stop-returned):
p50 / p95 (stop-returned → mic re-armed):
Physical audible check (separate human observation):

Tester notes:
Final status: NOT RUN / PASS / FAIL
```

## Release gate

Do not claim physical-device acceptance until the relevant complete matrix is actually run. A CI pass, fake recognizer, simulated audio callback, or synthetic transcript fixture cannot be promoted to physical-device evidence. Any failure must include the app release SHA, device/browser details, and a reproducible case ID.
