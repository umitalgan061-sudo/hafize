# Hafize yayın durumu

| Alan | Değer | Kaynak | Zaman (UTC) |
|---|---|---|---|
| Canlı (Render) commit | `c7a8ec9` (#1453) | Render sürüm işi 49292899117: "Doğrulandı: Hafize Render c7a8ec9… yayında"; üç "İşlev doğrulandı" satırı | 2026-12-14 13:06 |
| Önceki canlı | `5e37eba` (#1451) | Aynı günlük: "canlı 5e37eba, main c7a8ec9, kalite success, karar deploy (RUNTIME_CHANGED)" | 2026-12-14 13:05 |
| `main` | `c7a8ec9` | GitHub | 2026-12-14 |
| `main` kalite | Başarılı (dört zorunlu denetim), koşu 49292641102 | Hafize quality push koşusu | 2026-12-14 |
| `main` koruması | "Hafize Main Protection" etkin, istisnasız | GitHub kural API'si | 2026-12-14 12:27 |
| Canlıda olmayan merge'ler | Yok (belge ve iş akışı değişiklikleri dağıtım tetiklemez) | | |
| Android APK | `hafize-mobile-debug-apk` (koşu 49283061994, 30 gün saklanır). Android debug anahtarıyla imzalı, v2 imza şeması apksigner ile doğrulandı. APK SHA-256 `09c49bbeaedb0a4a137e733cbcc0af422895a0a7284ffa4d34ef9a45fb77b51b`, paket `ai.hafize.mobile` 0.1.0-pilot, compileSdk 35. Sürüm (release) imzası yok, dağıtıma uygun değil, gerçek cihazda test edilmedi | `hafize-android.yml` | 2026-12-14 12:13 |

## Nasıl doğrulanır

- Sürüm işi (`hafize-render-release.yml`) dağıtımdan sonra `/release.json` içindeki SHA'yı `main` ile karşılaştırır ve günlüğe "canlı X, main Y, karar Z" yazar.
- Dağıtım yalnızca `Hafize quality` push koşusu yeşil olan commit için yapılır.


Not: Render adresine bu çalışma ortamından doğrudan erişilemiyor (vekil sunucu 403); canlı SHA sürüm işinin günlüğünden okunur. Upstash ücretsiz kotası 10 Aralık'ta doldu ve 1 Ocak'ta yenilenecek; o tarihe kadar Upstash'e bağlı özellikler (oturum geri yükleme, zamanlamalar, şifreli yedek) bozulmuş modda çalışır.
