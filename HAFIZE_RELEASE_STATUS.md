# Hafize yayın durumu

| Alan | Değer | Kaynak | Zaman (UTC) |
|---|---|---|---|
| Canlı (Render) commit | `511816a` (#1430; #1425–#1431 dahil) | Render sürüm işi 49275317455: "Doğrulandı: Hafize Render 511816a… yayında ve /api/health/live yanıt veriyor" | 2026-12-14 11:27 |
| Önceki canlı | `5ae3516` (#1423) | Aynı günlük: "canlı 5ae3516, main 511816a, kalite success, karar deploy (RUNTIME_CHANGED)" | 2026-12-14 11:25 |
| `main` | `511816a` | GitHub | 2026-12-14 11:25 |
| `main` kalite | Başarılı | Hafize quality push koşusu (511816a) | 2026-12-14 11:24 |
| Canlıda olmayan merge'ler | Yok (belge güncellemeleri hariç; belgeler dağıtım tetiklemez) | | |
| Android APK | İmzasız debug APK GitHub Actions'ta derlendi (#1393 + main, koşu 49274855897; birim testleri ve lint geçti). İmzalanmadı, dağıtılmadı, gerçek cihazda test edilmedi | `hafize-android.yml` | 2026-12-14 11:24 |

## Nasıl doğrulanır

- Sürüm işi (`hafize-render-release.yml`) dağıtımdan sonra `/release.json` içindeki SHA'yı `main` ile karşılaştırır ve günlüğe "canlı X, main Y, karar Z" yazar.
- Dağıtım yalnızca `Hafize quality` push koşusu yeşil olan commit için yapılır.


Not: Render adresine bu çalışma ortamından doğrudan erişilemiyor (vekil sunucu 403); canlı SHA sürüm işinin günlüğünden okunur. Upstash ücretsiz kotası 10 Aralık'ta doldu ve 1 Ocak'ta yenilenecek; o tarihe kadar Upstash'e bağlı özellikler (oturum geri yükleme, zamanlamalar, şifreli yedek) bozulmuş modda çalışır.
