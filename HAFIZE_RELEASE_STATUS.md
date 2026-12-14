# Hafize yayın durumu

| Alan | Değer | Kaynak | Zaman (UTC) |
|---|---|---|---|
| Canlı (Render) commit | `5ae3516` (#1423) | Render sürüm işi 49269470551: "Doğrulandı: ... yayında ve /api/health/live yanıt veriyor" | 2026-12-14 10:54 |
| Önceki canlı | `f454acb` | Aynı günlük: "canlı f454acb, main 5ae3516, kalite success, karar deploy" | 2026-12-14 10:54 |
| `main` | `5ae3516` (#1423) | GitHub | 2026-12-14 10:54 |
| `main` kalite | Başarılı | Hafize quality push koşusu (5ae3516) | 2026-12-14 10:54 |
| Canlıda olmayan merge'ler | Yok (bu belge güncellemesi hariç; belgeler dağıtım tetiklemez) | | |
| Android APK | Derlenmedi (bu ortamda Android SDK yok), imzalanmadı, cihazda test edilmedi | PR #1393 | |

## Nasıl doğrulanır

- Sürüm işi (`hafize-render-release.yml`) dağıtımdan sonra `/release.json` içindeki SHA'yı `main` ile karşılaştırır ve günlüğe "canlı X, main Y, karar Z" yazar.
- Dağıtım yalnızca `Hafize quality` push koşusu yeşil olan commit için yapılır.


Not: Render adresine bu çalışma ortamından doğrudan erişilemiyor (vekil sunucu 403); canlı SHA sürüm işinin günlüğünden okunur. Upstash ücretsiz kotası 10 Aralık'ta doldu ve 1 Ocak'ta yenilenecek; o tarihe kadar Upstash'e bağlı özellikler (oturum geri yükleme, zamanlamalar, şifreli yedek) bozulmuş modda çalışır.
