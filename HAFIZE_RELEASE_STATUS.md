# Hafize yayın durumu

| Alan | Değer | Kaynak | Zaman (UTC) |
|---|---|---|---|
| Canlı (Render) commit | `02a9a11` (#1477; #1478, #1479, #1480 dahil) | Render sürüm koşusu 49361797616: "Doğrulandı: Hafize Render 02a9a11… yayında"; üç "İşlev doğrulandı" satırı | 2026-12-14 |
| Önceki canlı | `f902fb9` (#1475) | Koşu 49355719366; ondan önce `f36f3a2` (koşu 49353010650) | 2026-12-14 |
| `main` | `02a9a11` | GitHub | 2026-12-14 |
| `main` kalite | `02a9a11` push koşusu 49360894854 başarılı | Hafize quality push koşusu | 2026-12-14 |
| `main` koruması | "Hafize Main Protection" etkin, istisnasız | GitHub kural API'si | 2026-12-14 12:27 |
| Canlıda olmayan merge'ler | Yok (belge ve iş akışı değişiklikleri dağıtım tetiklemez) | | |
| Android APK | `hafize-mobile-debug-apk`, `main` `4564d21` üzerinde koşu 49338503267 (30 gün saklanır). Debug anahtarıyla imzalı, test amaçlı. APK SHA-256 `b73b745454ab4eb6617a78a671dfe86c0c7bdf14c2c339fad2bed7762c171d05`. Sesli yanıt dahil. Sürüm imzası yok, gerçek cihazda test edilmedi | `hafize-android.yml` | 2026-12-14 |

## Nasıl doğrulanır

- Sürüm işi (`hafize-render-release.yml`) dağıtımdan sonra `/release.json` içindeki SHA'yı `main` ile karşılaştırır ve günlüğe "canlı X, main Y, karar Z" yazar.
- Dağıtım yalnızca `Hafize quality` push koşusu yeşil olan commit için yapılır.


Not: Render adresine bu çalışma ortamından doğrudan erişilemiyor (vekil sunucu 403); canlı SHA sürüm işinin günlüğünden okunur. Upstash ücretsiz kotası 10 Aralık'ta doldu ve 1 Ocak'ta yenilenecek; o tarihe kadar Upstash'e bağlı özellikler (oturum geri yükleme, zamanlamalar, şifreli yedek) bozulmuş modda çalışır.
