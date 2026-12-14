# Hafize test matrisi

"Otomatik" = CI'da koşan test. "Simülasyon" = sahte sağlayıcıyla. "Gerçek" = canlı ortam veya fiziksel cihaz.

| Senaryo (kullanıcı listesi) | Test | Tür | Durum |
|---|---|---|---|
| Upstash kotasının dolması | `scripts/test-owner-login-quota-outage.mjs`, `lib/upstash-rest-guard.test.ts` | Simülasyon | Var, CI'da |
| Upstash bağlantısının kesilmesi | `scripts/test-account-session-shell-outage.mjs` (hesap dizini erişilemez) | Simülasyon | Var, CI'da; ağ kesintisi ayrıca eklenecek |
| Polling başına denetim yazımı | `lib/durable-audit-policy.test.ts` | Birim | #1410 |
| Render yeniden başlatılması / SQLite kaybı | — | — | Eksik (bulgu 4, 6 ile eklenecek) |
| NVIDIA ve Groq kesintileri, 429/5xx | `lib/model-router*.test.ts` ve ilgili | Simülasyon | Kısmen; 429'un anahtar geneli davranışı eksik |
| Oturum süresinin dolması | `scripts/test-member-access.mjs` | Simülasyon | Kısmen |
| Yetkisiz yönetim merkezi erişimi | `scripts/test-account-session-shell-outage.mjs`, `scripts/test-member-access.mjs` | Simülasyon | Var |
| Bellek yetersizliği | — | — | Eksik |
| Eş zamanlı kullanıcı istekleri | `lib/rate-limit.test.ts` | Birim | Kısmen |
| Yarım kalan ajan görevleri | ajan günlüğü testleri | Simülasyon | Kısmen |
| Veri migrasyonu hatası | — | — | Eksik |
| Başarısız dağıtım | `scripts/render-release-plan.test.mjs` | Birim | Var |
| Birden fazla sağlayıcının aynı anda devre dışı kalması | — | — | Eksik |
| Şifreli yedeğin geri okunup doğrulanması (1 Ocak sonrası) | `lib/backup-upstash.test.ts`, `public/typed/runtime-intelligence-display.test.ts` | Simülasyon | Var, CI'da (#1430); gerçek doğrulama Upstash kotası açılınca |
| Tarayıcı işçisi imajının eksik dosyayla çökmesi | `lib/browser-worker-image.test.ts` | Birim | Var (#1427) |
| Uyanışta arka plan yoklamaları | `lib/background-probe-gate.test.ts` | Birim | Var (#1429) |
| Android: derleme, birim testleri, lint | `.github/workflows/hafize-android.yml`, `CommandPolicyTest.kt` | Otomatik (GitHub Actions) | #1393 + main ile geçti (koşu 49274855897) |
| Android: sistem asistanı, Hey Hafize, turuncu animasyon, sesli komut | — | Gerçek cihaz | Yapılmadı: imzalı APK ve cihaz yok |

## Son yerel koşu (14 Ara, `hafize/claude-backup-verify` + main)

Tam Vitest: 276 dosya geçti, 8 atlandı; 1993 test geçti, 10 atlandı. typecheck, check:modern, hesap kesintisi testleri, build ve boot smoke geçti. Yerel Node 22.23 (CI Node 24.21 ve 26.10).
