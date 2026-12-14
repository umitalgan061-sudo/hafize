# Hafize yayın durumu

| Alan | Değer | Kaynak | Zaman (UTC) |
|---|---|---|---|
| Canlı (Render) commit | `63ac8bc` (#1469; #1470 ve #1471 dahil) | Render sürüm koşusu 49350238454: "Doğrulandı: Hafize Render 63ac8bc… yayında"; üç "İşlev doğrulandı" satırı | 2026-12-14 |
| Önceki canlı | `671fca8` (#1470) | Koşu 49348688671; ondan önce `58582d3` (koşu 49345490319) | 2026-12-14 |
| `main` | `b628fda` (#1472, henüz bağlanmamış tarayıcı politikası) | GitHub | 2026-12-14 |
| `main` kalite | `5e9cb60` push koşusu başarılı; `b628fda` için koşu bekleniyor | Hafize quality push koşusu | 2026-12-14 |
| `main` koruması | "Hafize Main Protection" etkin, istisnasız | GitHub kural API'si | 2026-12-14 12:27 |
| Canlıda olmayan merge'ler | Yok (belge ve iş akışı değişiklikleri dağıtım tetiklemez) | | |
| Android APK | `hafize-mobile-debug-apk`, `main` `4564d21` üzerinde koşu 49338503267 (30 gün saklanır). Debug anahtarıyla imzalı, test amaçlı. APK SHA-256 `b73b745454ab4eb6617a78a671dfe86c0c7bdf14c2c339fad2bed7762c171d05`. Sesli yanıt dahil. Sürüm imzası yok, gerçek cihazda test edilmedi | `hafize-android.yml` | 2026-12-14 |

## Nasıl doğrulanır

- Sürüm işi (`hafize-render-release.yml`) dağıtımdan sonra `/release.json` içindeki SHA'yı `main` ile karşılaştırır ve günlüğe "canlı X, main Y, karar Z" yazar.
- Dağıtım yalnızca `Hafize quality` push koşusu yeşil olan commit için yapılır.


Not: Render adresine bu çalışma ortamından doğrudan erişilemiyor (vekil sunucu 403); canlı SHA sürüm işinin günlüğünden okunur. Upstash ücretsiz kotası 10 Aralık'ta doldu ve 1 Ocak'ta yenilenecek; o tarihe kadar Upstash'e bağlı özellikler (oturum geri yükleme, zamanlamalar, şifreli yedek) bozulmuş modda çalışır.
