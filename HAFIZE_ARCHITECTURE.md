# Hafize mimari özeti (devir için)

Ayrıntılı alt sistem belgeleri `docs/` altında. Bu dosya yalnızca devralan oturumun bilmesi gerekenleri özetler.

## Çalışma ortamı

- Canlı: Render Free, `hafize-free` servisi (Frankfurt, 512 MB, tek örnek, boşta uyur). `render.yaml` `autoDeployTrigger: off`; dağıtım `.github/workflows/hafize-render-release.yml` ile, yalnızca `Hafize quality` push koşusu yeşil olan en yeni `main` için, günde iki kez (05:17 ve 17:17 UTC, GitHub gecikmesiyle) veya elle. Canlı SHA'yı `/release.json` ile kendisi doğrular.
- Firebase Hosting (`firebase-hosting-live.yml`) eski web sürümüdür; aktif sürüm Render.
- Sunucu: `server.ts` (tek dosyada yönlendirici ve ajan döngüsü). Kimlik, oturum ve hesap kontrolleri `lib/production-guard.ts` içinde; bu modül `--import` ile `server.ts`'den önce yüklenir ve `http.createServer`'ı sarar.

## Depolama ve sorunları

| Veri | Nerede | Kalıcı mı |
|---|---|---|
| Uzun süreli hafıza, kurallar, görev sonuçları, yerel hesap dizini | SQLite, `HAFIZE_DATA_DIR` (Render'da /tmp) | Hayır: uyku/dağıtım/bellek taşmasında silinir (bulgu 6) |
| Konuşma senkronu, ajan günlüğü ve kontrol noktaları, zamanlama, izleyiciler, görseller, avatar, hesap denetimi, sahip oturum kurtarma | Upstash Redis REST | Evet; ücretsiz plan 500K komut/ay |

- Upstash çağrıları `lib/upstash-rest-guard.ts` devre kesicisinden geçer (kota: 1 saat duraklama). PR #1410 ile süreç başına tek devre (`sharedUpstashRestGuard`).
- Render uyandıktan sonra yerel hesap dizini boştur; sahip oturumu Upstash'teki karma anahtarlı kayıttan kurtarılır. Upstash kotadaysa bütün özel API'ler 503 döner (bulgu 4, açık).

## Ücretsiz kalıcı depolama seçenekleri (değerlendirme, henüz uygulanmadı)

- Upstash'te tek şifreli anlık görüntü anahtarı (debounce ile, ör. 10 dakikada en fazla bir yazım) ve açılışta otomatik geri yükleme. Ek servis gerektirmez, kota etkisi küçük.
- Özel bir GitHub deposuna şifreli anlık görüntü (GitHub App zaten var). Komut kotası yok; gecikme ve API limiti var.
- Render Free kalıcı disk sunmaz; ücretli disk kullanılmayacak.

## Modeller

NVIDIA NIM (`lib/model-router.ts` varsayılan zinciri), Groq (gerçek bütçe: `lib/free-groq-budget.ts`), OpenRouter, isteğe bağlı Ollama ve AMD yolu. NVIDIA için ön plan RPM sınırı yok (bulgu 9).

## Diğer bileşenler

- `browser-worker/`: ayrı Render servisi; politika gereği yalnızca `kentrehberi.ankara.bel.tr`.
- `mobile/android/`: PR #1393'te (açık). Derlenmedi, cihazda test edilmedi.
