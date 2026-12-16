# Hafize Android native pilot

This isolated Android application is a first implementation, not a production APK.
It uses platform views, Kotlin and Android intents; no paid SDKs, API keys, account tokens,
unattended background recording, AccessibilityService, overlay permission or app inventory permission.

## Build (local, JDK 17 / Android SDK 35 / Gradle 8.11.1)
Open this folder in Android Studio, or install the documented Gradle version and run:
```
gradle :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```
Gradle wrapper binaries and signing keys are intentionally not included. The debug APK
is an engineering test package, not an official signed release.

## "Hey Hafize" listening (foreground microphone service)
`HafizeListenService` is the only place the app listens without a per-utterance tap. Its
rules are in `ListenPolicy.kt` and unit-tested:
- It starts only from the "Hey Hafize · Başlat / Durdur" button (never at boot, never
  restarted by the system: `START_NOT_STICKY`).
- It needs microphone permission and, on Android 13+, notification permission so the
  ongoing notification and its **Durdur** button are always visible. Android's own
  microphone indicator shows while it runs.
- It stops when the screen turns off or locks, when the microphone permission is
  revoked, when the notification's Durdur is pressed, or after 30 minutes.
- Blocking the notification channel stops listening. Deleting the samples cancels
  enrollment and stops the service. Switching apps keeps the ongoing notification.
- A match releases AudioRecord first. When Hafize is the active Android assistant,
  a single-use in-process ticket opens the orange panel for one local utterance
  (20 seconds maximum). No automatic network recognizer or command execution.
  Without the role, tap the notification. Without local recognition, type.
- Audio frames go only to the on-device `WakeEngine`; nothing is sent to a server.
- No trained keyword model is bundled. Listening starts only after the owner records at
  least 3 personal samples with the "\"Hey Hafize\" örneği kaydet" button
  (`PersonalKeyword.kt`, `WakeEnrollment.kt`); without them the button reports that the
  model is missing and does **not** start the microphone. The personal model is labelled
  as unmeasured everywhere; a trained model still needs wake-rate and false-wake
  measurements.
- `TrainedKeyword.kt` can load a model trained by `mobile/wake-model/hey_hafize.py` from the
  assets `wake/hey-hafize.hkws` and `wake/hey-hafize.card`. It checks the model's SHA-256
  against the card, the format, `synthetic=false` and every measurement gate in its own
  constants, and falls back to the personal model on any mismatch. No such asset ships yet.

## Pilot workflow
- Open Hafize, optionally choose it as the Android assistant. OEM role eligibility,
  voice session window size and invocation gestures need physical-device checks.
- Type or explicitly start a single Turkish utterance. Prefer on-device recognition.
  If unavailable, type or explicitly approve the system provider for that utterance.
- The orange border follows the current local interaction phase; OS controls its window.
- Review and confirm a bounded local command. Alarm/timer opens the system confirmation UI.
  Intent acceptance is not confirmation that the destination completed the request.
- For other questions, manually copy the draft if desired and open the current Hafize Web
  in the browser. Existing account login and NIM/Groq stay on the web backend. The native
  pilot does not implement authenticated streaming yet.

## Release gates
Before claiming a usable Android release: assemble and lint; emulator installation;
assistant selection on Android 10/12/14/15 and OEM devices; mic deny/revoke, local provider
missing, stop/restart, rotation, lock, background, provider timeout, missing app and reduced
motion. Confirm no microphone remains active after leaving UI. Test app launch and actual
alarm/timer result separately. Verify signing, upgrade and rollback. Do not bypass secure
screens or Android permissions.

## Next independent milestones
1. On-device wake phrase: Turkish training corpus with rights/consent, held-out speaker/noise
   evaluation, per-device supported hotword mechanism, no continuous SpeechRecognizer loop,
   visible microphone controls, battery tests and false accept/reject measurements.
2. Native cloud: owner/device-bound authenticated browser authorization (PKCE or audited
   equivalent), short-lived scoped credentials, Keystore, streaming/cancel, no key in APK.
   Reuse existing Hafize server and device action approval boundaries; no parallel model stack.
3. Speech output with supported Turkish TTS, interruption/audio focus; explicit screen assist
   data and separately consented MediaProjection; no credential or secure-screen capture.
4. Reliable device capability registry, typed app adapters, action receipts, idempotency,
   notifications, offline queue for safe work only, encrypted history and revocable sessions.
5. Reproducible Android build and owner-controlled signing in a separately authorized CI change.
   Existing web deployment is independent; merge alone does not distribute an APK.
6. iOS App Intents and platform-limited UI, separate signed distribution.

References: Android VoiceInteractionService / VoiceInteractionSession API,
SpeechRecognizer (single utterance), AlarmClock common intents, AGP 8.9 release notes.

## Hey Hafize uyandırma motoru (kaynak, 14 Aralık 2026)

`WakeEngine.kt` cihaz üzerinde üç katmanı uygular: enerji tabanlı ses etkinliği algılama (uyarlanır gürültü tabanı), anahtar kelime modeli arayüzü (`KeywordSpotter`) ve uyandırma doğrulaması (art arda eşik üstü kare şartı ve tekrar engelleyen bekleme süresi). Anahtar kelime modeli yalnız konuşma varken çalışır; böylece sessizlikte işlemci harcanmaz. Motorun ağ erişimi yoktur.

Durum: kaynak ve birim testleri var (`WakeEngineTest.kt`, `PersonalKeywordTest.kt`).

**Kişisel örnek modeli (15 Aralık 2026):** Eğitilmiş Türkçe model gelene kadar Hafize, sahibinin kendi sesinden öğrenir. Uygulamadaki "\"Hey Hafize\" örneği kaydet" düğmesine her dokunuşta yaklaşık 2,5 saniyelik tek bir kayıt alınır; konuşma kısmı ses etkinliği algılamasıyla ayrılır, MFCC ses özelliklerine çevrilir ve ses kaydının kendisi saklanmaz. En az 3, en fazla 5 örnek tutulur. Öncekilerden çok farklı (başka bir kelime, öksürük, gürültülü kayıt), çok kısa ya da çok uzun örnek reddedilir; böylece eşik gevşemez. Dinleme sırasında son konuşma parçası dinamik zaman bükmesiyle (DTW) örneklerle karşılaştırılır; eşik, örneklerin birbirine olan uzaklığından türetilir. Özellikler yalnız uygulamanın özel klasöründe (`files/wake/hey-hafize.hzkw`) durur; uygulamada yedekleme kapalıdır ve hiçbir şey sunucuya gönderilmez. "Kişisel örnekleri sil" düğmesi hepsini siler. Bozuk ya da eksik dosya model sayılmaz.

Bu model **eğitilmiş değildir ve doğruluğu ölçülmedi**: gerçek cihazda uyanma oranı, yanlış uyanma, farklı ortamlar ve pil tüketimi ölçülmeden hazır gösterilmez; uygulama ve bildirim de bunu söyler. Birim testleri yalnız yapay seslerle eşleştirme, reddetme, dosya bütünlüğü ve motor entegrasyonunu doğrular.

Önceki durum notu: **Eğitilmiş bir Türkçe "Hey Hafize" modeli yok**; model yüklenmeden motor `MODEL_MISSING` durumunu bildirir ve hazır gösterilmez. Mikrofonu arka planda sürekli dinleyen servis henüz eklenmedi: bu, `FOREGROUND_SERVICE_MICROPHONE` izni ve kalıcı bildirim gerektirir; yeni hassas izin olduğu için Ümit'in onayı bekleniyor. Gerçek cihazda doğruluk, yanlış uyanma ve pil ölçülmedi.
