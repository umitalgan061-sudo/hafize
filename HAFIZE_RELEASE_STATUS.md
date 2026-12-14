# Hafize yayın durumu

| Alan | Değer | Kaynak | Zaman (UTC) |
|---|---|---|---|
| Canlı (Render) commit | `dd686e7` (#1446) | Render sürüm işi 49285715762: "Doğrulandı: Hafize Render dd686e7… yayında"; üç "İşlev doğrulandı" satırı | 2026-12-14 12:27 |
| Önceki canlı | `60cfa73` (#1443) | Aynı günlük: "canlı 60cfa73, main dd686e7, kalite success, karar deploy (RUNTIME_CHANGED)" | 2026-12-14 12:25 |
| `main` | `dd686e7` | GitHub | 2026-12-14 12:22 |
| `main` kalite | Başarılı (dört zorunlu denetim) | Hafize quality push koşusu | 2026-12-14 12:24 |
| `main` koruması | "Hafize Main Protection" etkin, istisnasız | GitHub kural API'si | 2026-12-14 12:27 |
| Canlıda olmayan merge'ler | Yok (belge ve iş akışı değişiklikleri dağıtım tetiklemez) | | |
| Android APK | `hafize-mobile-debug-apk` (koşu 49283061994, 30 gün saklanır). Android debug anahtarıyla imzalı, v2 imza şeması apksigner ile doğrulandı. APK SHA-256 `09c49bbeaedb0a4a137e733cbcc0af422895a0a7284ffa4d34ef9a45fb77b51b`, paket `ai.hafize.mobile` 0.1.0-pilot, compileSdk 35. Sürüm (release) imzası yok, dağıtıma uygun değil, gerçek cihazda test edilmedi | `hafize-android.yml` | 2026-12-14 12:13 |

## Nasıl doğrulanır

- Sürüm işi (`hafize-render-release.yml`) dağıtımdan sonra `/release.json` içindeki SHA'yı `main` ile karşılaştırır ve günlüğe "canlı X, main Y, karar Z" yazar.
- Dağıtım yalnızca `Hafize quality` push koşusu yeşil olan commit için yapılır.


Not: Render adresine bu çalışma ortamından doğrudan erişilemiyor (vekil sunucu 403); canlı SHA sürüm işinin günlüğünden okunur. Upstash ücretsiz kotası 10 Aralık'ta doldu ve 1 Ocak'ta yenilenecek; o tarihe kadar Upstash'e bağlı özellikler (oturum geri yükleme, zamanlamalar, şifreli yedek) bozulmuş modda çalışır.
