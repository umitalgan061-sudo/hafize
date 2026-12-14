# Hafize yayın durumu

| Alan | Değer | Kaynak | Zaman (UTC) |
|---|---|---|---|
| Canlı (Render) commit | `15eba12` (#1391) | Render sürüm işi günlüğü | 2026-12-13 19:55 |
| `main` | `db41b19` (#1409) | GitHub | 2026-12-14 |
| `main` kalite | Bekleniyor | Hafize quality push koşusu | |
| Canlıda olmayan merge'ler | #1392, #1394–#1409 | compare `15eba12...main` | |
| Android APK | Derlenmedi, imzalanmadı, cihazda test edilmedi | PR #1393 | |

## Nasıl doğrulanır

- Sürüm işi (`hafize-render-release.yml`) dağıtımdan sonra `/release.json` içindeki SHA'yı `main` ile karşılaştırır ve günlüğe "canlı X, main Y, karar Z" yazar.
- Dağıtım yalnızca `Hafize quality` push koşusu yeşil olan commit için yapılır.
