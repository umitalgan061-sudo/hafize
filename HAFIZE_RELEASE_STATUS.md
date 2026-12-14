# Hafize yayın durumu

| Alan | Değer | Kaynak | Zaman (UTC) |
|---|---|---|---|
| Canlı (Render) commit | `1fe4c2f` (#1437; #1433–#1437 dahil) | Render sürüm işi 49279759210: "Doğrulandı: Hafize Render 1fe4c2f… yayında ve /api/health/live yanıt veriyor" | 2026-12-14 11:53 |
| Önceki canlı | `511816a` (#1430) | Aynı günlük: "canlı 511816a, main 1fe4c2f, kalite success, karar deploy (RUNTIME_CHANGED)" | 2026-12-14 11:51 |
| `main` | `1fe4c2f` | GitHub | 2026-12-14 11:51 |
| `main` kalite | Başarılı | Hafize quality push koşusu (1fe4c2f) | 2026-12-14 11:50 |
| Canlıda olmayan merge'ler | Yok (belge güncellemeleri hariç; belgeler dağıtım tetiklemez) | | |
| Android APK | İmzasız debug APK GitHub Actions'ta derlendi (#1393 + main, koşu 49274855897; birim testleri ve lint geçti). İmzalanmadı, dağıtılmadı, gerçek cihazda test edilmedi | `hafize-android.yml` | 2026-12-14 11:24 |

## Nasıl doğrulanır

- Sürüm işi (`hafize-render-release.yml`) dağıtımdan sonra `/release.json` içindeki SHA'yı `main` ile karşılaştırır ve günlüğe "canlı X, main Y, karar Z" yazar.
- Dağıtım yalnızca `Hafize quality` push koşusu yeşil olan commit için yapılır.


Not: Render adresine bu çalışma ortamından doğrudan erişilemiyor (vekil sunucu 403); canlı SHA sürüm işinin günlüğünden okunur. Upstash ücretsiz kotası 10 Aralık'ta doldu ve 1 Ocak'ta yenilenecek; o tarihe kadar Upstash'e bağlı özellikler (oturum geri yükleme, zamanlamalar, şifreli yedek) bozulmuş modda çalışır.
