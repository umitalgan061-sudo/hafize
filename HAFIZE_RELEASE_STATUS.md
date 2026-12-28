# Hafize yayın durumu

## 20 Aralık 2026 · Sesli sohbet sağlamlaştırması

- #1690 → 117b42d canlıda doğrulandı (açılış 7,1 sn, bellek 148 MB / 512 MB, şifreli yedek çalışıyor, işçi parmak izleri değişmedi). Geri dönüş: e796bd1.
- Bu PR: seçilen ses başlatılamazsa cihaz sesiyle okuma (yanıt başına bir kez).

## 19 Aralık 2026 · 3dba336 (#1687)

- Komut kütüphanesinin tanı ekranı ve güvenli onarım `invalid is not defined` hatasıyla çöküyordu; düzeltildi. Render'a çıktı; açılış 7,3 sn, bellek 147 MB / 512 MB, şifreli yedek geri okunup doğrulandı, üç işlev denetimi geçti. Geri dönüş noktası: `982e246`.

| Bileşen | Durum |
|---|---|
| Uygulama | Test geçti, birleştirildi, canlı (`3dba336`) |
| Bulut işçisi | Değişmedi; canlı işçi `5a441be` |
| Windows yardımcısı | Hash değişmedi (`ff99f2a9`) |
| Android | Değişmedi |

## 19 Aralık 2026 · 7726502 (#1682), 3b1d361 (#1683), 6f4ac9c (#1684), 982e246 (#1685)

Her sürüm ayrı yayınlandı ve doğrulandı (açılış, bellek, şifreli yedeğin geri okunması, üç işlev denetimi):
- `7726502` sesli sohbette telefon mikrofonu Hafize konuşurken kapanıyor: açılış 6,8 sn, 138 MB / 512 MB.
- `3b1d361` Türkçe yönlendirme düzeltmesi: açılış 7,6 sn, 138 MB.
- `6f4ac9c` canlı sekmeden Excel'e aktarma: açılış 6,9 sn, 145 MB.
- `982e246` sıkıştırılmış shapefile okuma: açılış 7,3 sn, 131 MB. Canlı `/api/browser/versions`: commit `982e246`, yardımcı `sha256:ff99f2a939bb7c3e`, işçi `sha256:953401b93473575b` (değişmedi).

Geri dönüş zinciri: 982e246 → `6f4ac9c` → `3b1d361` → `7726502` → `c72c5da`. Veri tablosu değişmedi; geri dönüş güvenli.

| Bileşen | Durum |
|---|---|
| Uygulama | Test geçti, birleştirildi, canlı (`982e246`) |
| Bulut işçisi | Değişmedi; canlı işçi `5a441be` |
| Windows yardımcısı | Hash değişmedi (`ff99f2a9`) |
| Android | Değişmedi (web sesli sohbet değişikliği Android tarayıcıda da geçerli) |

## 18 Aralık 2026 · Yeni yetenekler: d689abd (#1675), f724940 (#1676), 77fee39 (#1677), ea7ea33 (#1678), c99e718 (#1679), c72c5da (#1680)

Her sürüm ayrı yayınlandı ve doğrulandı (açılış, bellek, şifreli yedeğin geri okunması, üç işlev denetimi):
- `d689abd` PowerPoint dosyası ve .pptx eki okuma: açılış 7,6 sn, 131 MB / 512 MB.
- `f724940` CSV, Markdown ve takvim (.ics) dosyası: açılış 7,1 sn, 143 MB.
- `77fee39` PDF dosyası: açılış 8,3 sn, 142 MB.
- `ea7ea33` `geo_compute` (koordinat dönüşümü, mesafe, alan): açılış 7,2 sn, 143 MB.
- `c99e718` `qr_create` (QR kodu): açılış 7,0 sn, 145 MB.
- `c72c5da` GeoJSON ve KML dosyası: açılış 7,2 sn, 145 MB. Canlı `/api/browser/versions`: commit `c72c5da`, yardımcı `sha256:ff99f2a939bb7c3e`, işçi `sha256:953401b93473575b` (değişmedi).

Üç sürüm `generated_artifacts` tablosuna yeni biçim ekleyen geçiş içeriyor; her biri satırları değiştirmeden kopyalıyor ve canlıda sorunsuz çalıştı. Geri dönüş zinciri: c72c5da → `c99e718` → `ea7ea33` → `77fee39` → `f724940` → `d689abd` → `f77dd3d`. Yeni biçimlerden önceki bir sürüme dönülürse o biçimlerdeki dosyalar indirilemez (24 saat içinde zaten silinir); tablo geçişi geri alınmaz.

| Bileşen | Durum |
|---|---|
| Uygulama | Test geçti, birleştirildi, canlı (`c72c5da`) |
| Bulut işçisi | Değişmedi; canlı işçi `5a441be`, API `953401b9` bekliyor |
| Windows yardımcısı | Hash değişmedi (`ff99f2a9`) |
| Android | Değişmedi |

## 18 Aralık 2026 · c052788 (#1672) ve f77dd3d (#1673)

- `c052788`: Render'a çıktı; açılış 6,8 sn, bellek 145 MB / 512 MB, şifreli yedek geri okunup doğrulandı, üç işlev denetimi geçti. Çok adımlı görevler tek kart olarak görünüyor. Geri dönüş noktası: `60841b1`.
- `f77dd3d`: Render'a çıktı; açılış 7,2 sn, bellek 141 MB / 512 MB, şifreli yedek geri okunup doğrulandı, üç işlev denetimi geçti. Üretilen Word/Excel dosyaları 24 saat sonra siliniyor (Ümit'in 18 Aralık onayı). Canlı `/api/browser/versions`: commit `f77dd3d`, yardımcı `sha256:ff99f2a939bb7c3e`, işçi `sha256:953401b93473575b` (değişmedi). Geri dönüş noktası: `c052788`.

| Bileşen | Durum |
|---|---|
| Uygulama | Test geçti, birleştirildi, canlı (`f77dd3d`) |
| Bulut işçisi | Değişmedi; canlı işçi `5a441be`, API `953401b9` bekliyor; yeniden dağıtım ayrı karar |
| Windows yardımcısı | Hash değişmedi (`ff99f2a9`); cihazda yeniden doğrulama gerekmiyor |
| Android | Değişmedi |

## 18 Aralık 2026 · 60841b1 (#1668, #1669)

- Render'a çıktı; açılış 8,1 sn, bellek 144 MB / 512 MB, şifreli yedek geri okunup doğrulandı, üç işlev denetimi geçti. Canlı `/api/browser/versions`: commit `60841b1`, yardımcı `sha256:ff99f2a939bb7c3e`, işçi `sha256:953401b93473575b` (ikisi de değişmedi; Windows kurulumu güncel kalıyor). Geri dönüş noktası: `d9de717`.
- #1670 (`507f411`) yalnız test düzenini değiştirdi; çalışma koduna dokunmadığı için yayın gerektirmez.

| Bileşen | Durum |
|---|---|
| Uygulama | Test geçti, birleştirildi, canlı (`60841b1`) |
| Bulut işçisi | Değişmedi; canlı işçi `5a441be`, API `953401b9` bekliyor; yeniden dağıtım ayrı karar |
| Windows yardımcısı | Hash değişmedi (`ff99f2a9`); yeni güncelleyici mesajları `git pull --ff-only` ile gelir; cihazda doğrulanmadı |
| Android | Değişmedi |

## 18 Aralık 2026 · d9de717 (#1666)

- Render'a çıktı; açılış 6,8 sn, bellek 148 MB / 512 MB, şifreli yedek geri okunup doğrulandı, üç işlev denetimi geçti. Geri dönüş noktası: `8e61107`.

## 18 Aralık 2026 · 8e61107 (#1664, #1665)

- Render'a çıktı; açılış 6,8 sn, bellek 136 MB / 512 MB, şifreli yedek geri okunup doğrulandı, üç işlev denetimi geçti. Geri dönüş noktası: `0b08703`. Yalnız yönetim ve ayarlar arayüzü değişti.

## 18 Aralık 2026 · e65ec39, ba70f21, 0b08703 (#1660–#1662)

- `e65ec39` ve `ba70f21`: Render'a çıktı; açılış 7,0 sn, bellek 145 MB / 512 MB, şifreli yedek doğrulandı, üç işlev denetimi geçti. #1660'ın işçi tarafı Render işçisi yeniden dağıtılana kadar etkin değil.
- `0b08703`: Render'a çıktı; açılış 7,0 sn, bellek 140 MB / 512 MB, şifreli yedek geri okunup doğrulandı, üç işlev denetimi geçti. Geri dönüş noktası: `ba70f21`.

## 18 Aralık 2026 · 96458f3 (#1658)

- Canlıya alındı ve doğrulandı: açılış 7,0 sn, bellek 144 MB / 512 MB, şifreli yedek geri okundu; ana sayfa, kısa sağlık yanıtı ve oturumsuz özel API reddi geçti. Geri dönüş noktası: `8738166`.
- Kapsam: Türkçe tarayıcı niyeti (ürün araştırması, “sayfadaki” istekleri) ve yeni sınama seti. Tarayıcı işçisi ve yerel yardımcı kodu değişmedi.

## 18 Aralık 2026 · Acil durdurma düzeltmesi yayını

- `fec2193` (#1656): Render'a çıktı; açılış 7,3 sn, bellek 145 MB / 512 MB, şifreli yedek açılışta çözülüp birleştirildi, üç işlev denetimi geçti. Geri alma noktası: `a728472`.

## 18 Aralık 2026 · Bellek düzeltmesi yayını

- `a84bbe0` (#1654): Ana uygulama Render'a çıktı; açılış 7,9 sn, bellek 124 MB / 512 MB, şifreli yedek geri okunup doğrulandı, üç işlev denetimi geçti. Bulut işçisindeki tek canlı sekme değişikliği işçi yeniden dağıtılana kadar Render’da etkin değil. Geri alma noktası: `bf20e7d`.

## 18 Aralık 2026 · Bulut canlı sekmesi yayını

- `7b39ebb` (#1651, #1652): Render'a çıktı; açılış 8,6 sn, bellek 126 MB / 512 MB, şifreli yedek açılışta çözülüp birleştirildi, üç işlev denetimi geçti. `/api/browser/versions` canlıda `commit 7b39ebb`, işçi `sha256:44270adbf3ad20e3`, yardımcı `sha256:f2a7007ac4d642da`. Geri dönüş: `2699875`.

## 18 Aralık 2026 · Canlı sekme ve modelsiz site açma yayını

- `2699875` (#1647, #1648, #1649, #1650): Render'a çıktı; açılış 8,9 sn, bellek 143 MB / 512 MB, şifreli yedek geri okundu, üç işlev denetimi geçti. `/api/browser/versions` canlıda `commit 2699875`, işçi `sha256:44270adbf3ad20e3`, yardımcı `sha256:f2a7007ac4d642da`. Geri dönüş: `2b8eae4`.
- Bulut tarayıcı işçisi yeniden dağıtılmadı; yerel yardımcı değişmedi.

## 18 Aralık 2026 · Uyuyabilen Render, motor sürümleri ve gerçek tarayıcı testi yayınları

- `0f95f32` (#1640): Render'a çıktı; açılış 6,1 sn, bellek 143 MB / 512 MB, şifreli yedek geri okundu, üç işlev denetimi geçti. Geri dönüş: `987f2c1`.
- `dc8cfe6` (#1641): ilk yayın denemesi atlandı (başka dalın iptal edilen kalite koşusu, #1645 ile düzeltildi); `9bf2188` ile birlikte çıktı.
- `9bf2188` (#1641, #1643): Render'a çıktı; açılış 6,6 sn, bellek 141 MB / 512 MB, şifreli yedek geri okundu, üç işlev denetimi geçti. `/api/browser/versions` canlıda `commit 9bf2188`, işçi `sha256:75358fb2dd199ed6`, yardımcı `sha256:f2a7007ac4d642da` döndürüyor. Geri dönüş: `0f95f32`.
- `37b505f` (#1644, #1645): Render'a çıktı; açılış 6,6 sn, bellek 143 MB / 512 MB, şifreli yedek geri okundu, üç işlev denetimi geçti. Geri dönüş: `9bf2188`.
- Bulut tarayıcı işçisi yeniden dağıtılmadı; sahip Render panelinden yeniden dağıtınca yönetimdeki işçi denetimi “işçi kodu güncel” göstermeli.

## 17 Aralık 2026 · Kaynak bütçesi ve kısa ses komutları yayınları

- `6a2eab5` (#1637): Render'a çıktı; açılış 8,4 sn, bellek 116 MB / 512 MB, şifreli yedek geri okundu, ana sayfa, kısa sağlık yanıtı ve oturumsuz özel API reddi doğrulandı. Geri dönüş: `6464e78`.
- `f297e1d` (#1638): Render'a çıktı; açılış 7,2 sn, bellek 145 MB / 512 MB, şifreli yedek geri okundu, üç işlev denetimi geçti. Geri dönüş: `6a2eab5`. Yerel yardımcıda değişiklik yok; kısa komutlar sayfa tarafında çalışıyor.

## 17 Aralık 2026 · Niyet, sayfa tabloları, açılış ve işçi denetimi yayınları

- `b54eb17` (#1631): Render'a çıktı; açılış 6,5 sn, bellek 127 MB / 512 MB, şifreli yedek geri okundu. Geri dönüş: `099844c`.
- `415721c` (#1632): main kalite koşusunda Windows açılışı bir kez `BROWSER_START_TIMEOUT` verdi, yeniden çalıştırınca geçti; ardından Render'a çıktı. Açılış 6,6 sn, bellek 147 MB / 512 MB. Geri dönüş: `b54eb17`.
- `dbbba96` (#1633): Render'a çıktı; bellek 132 MB / 512 MB. Geri dönüş: `415721c`.
- `eb30ec6` (#1634): yalnız test, yayın gerekmedi.
- `6464e78` (#1635): Render'a çıktı; açılış 7,0 sn, bellek 144 MB / 512 MB, şifreli yedek geri okundu, ana sayfa, kısa sağlık yanıtı ve oturumsuz özel API reddi doğrulandı. Geri dönüş: `dbbba96`.
- Bulut tarayıcı işçisi yeniden dağıtılmadı: açılır pencere sertleştirmesi (#1627) ve commit bildirimi (#1635) sahip işçiyi Render panelinden yeniden dağıttığında geçerli olur. Ana uygulamanın canlı olması işçinin güncellendiği anlamına gelmiyor. Yerel yardımcı için depoyu çekip yeniden başlatmak gerekiyor (#1632, #1633).

## 17 Aralık 2026 · Açılır pencere, kaynaklı yanıt ve tam ekran yayınları

- `78e9961` (#1627): Render'a çıktı; açılış 7,8 sn, bellek 146 MB / 512 MB, şifreli yedek geri okundu, ana sayfa, kısa sağlık yanıtı ve oturumsuz özel API reddi doğrulandı. Geri dönüş: `b86aadf`.
- `d0286b1` (#1628): Render'a çıktı; açılış 10,0 sn, bellek 134 MB / 512 MB, şifreli yedek geri okundu. Geri dönüş: `78e9961`.
- `099844c` (#1629): Render'a çıktı; açılış 7,4 sn, bellek 139 MB / 512 MB, şifreli yedek geri okundu. Geri dönüş: `d0286b1`.
- Bulut tarayıcı işçisi: #1627 ile açılır pencereleri hemen kapatıyor (sertleştirme); bu ancak sahip işçiyi yeniden dağıttığında geçerli olur. Yerel yardımcı için depoyu çekip yeniden başlatmak gerekiyor.

## 17 Aralık 2026 · Genel web ve canlı sekme yayınları

- `806ab0e` (#1623): korumalı yayın iş akışı ile Render'a çıktı; açılış 6,7 sn, bellek 125 MB / 512 MB; ana sayfa, kısa sağlık yanıtı ve oturumsuz özel API reddi doğrulandı. Geri dönüş: `e43914a`.
- `b973223` (#1624): main kalite koşusunda “Windows local Chromium startup” bir kez `BROWSER_CONNECT_TIMEOUT` verdi, yalnız başarısız iş yeniden çalıştırılınca geçti; ardından Render'a çıktı. Açılış 6,6 sn, bellek 126 MB / 512 MB, şifreli yedek geri okundu, aynı üç işlev kontrolü geçti. Geri dönüş: `806ab0e`.
- `b86aadf` (#1625, çoklu sekme ve Windows açılış süresi): tüm PR kontrolleri ve iki gerçek Chromium testi geçti; Render'a çıktı, açılış 8,4 sn, bellek 127 MB / 512 MB, şifreli yedek geri okundu, aynı üç işlev kontrolü geçti. Geri dönüş: `b973223`.
- Bulut tarayıcı işçisi (hafize-browser-worker) bu üç değişiklikle güncellenmedi ve güncellenmesi gerekmiyor: genel web yalnız sahibin yerel yardımcısında açık. Yerel yardımcının yeni özellikleri alması için sahibin depoyu çekip yardımcıyı yeniden başlatması gerekiyor.

## 17 Aralık 2026 · Son kanıt

#1614 de498cf ana dal CI 50041549982 başarılı, #1615 3ff3a7c PR CI 50041773769 (2544/2544) başarılı ve merge. Son Render 556df39, dep-dchohi1ksfps739ud4vg. Korumalı workflow dispatch bağlantıda yok; doğrudan deploy yapılmadı. Word takip paketi CI ayrı, canlı değil.

## 17 Aralık 2026 · Üretkenlik kesiti

- #1609, #1610, #1611 ve #1612 merge edildi; son main `382b330`, #1612 PR CI 50020479540 (341 dosya/2534 test, dört zorunlu kontrol). #1613 CI ve merge ayrıca doğrulanmalı.
- Render son live `556df39244aa1e268489cc8972b4050a714bea19` / dep-dchohi1ksfps739ud4vg. Bu oturumda /release.json ve /api/health/live erişilemedi; korumalı yayın dispatch aracı yok. Doğrudan deploy yapılmadı. Dosya Analizi XLSX ve kota geliştirmeleri henüz canlı kabul görmedi.


## 17 Aralık 2026 · Son birleştirmeler

- #1606 c5f31ac, #1607 62393ce, #1608 377a7f8: dört zorunlu PR kontrolü başarılı. #1608 2524/2524. Render live 556df39, dep-dchohi1ksfps739ud4vg, 10.02 İstanbul. Yeni commitler henüz canlı değil; doğrudan HTTP uçları erişilemedi. Mevcut korumalı workflow dispatch bağlantıda yok, doğrudan deploy yapılmadı.
- Ses aşama ölçümleri sentetik test ve mevcut tarayıcı callback'lerine dayanır; gerçek fiziksel cihaz/sağlayıcı ölçümü yapılmadı.


## 17 Aralık 2026 · 10.02 sonrası yayın kaydı

- Render live `556df39244aa1e268489cc8972b4050a714bea19`, `dep-dchohi1ksfps739ud4vg`, 07:02:53 UTC. Yeni #1604 ve #1605 main'de (d89c7e2, ce00105), bu dağıtımda yok. #1606 CI/yayın ayrı doğrulanmalı. /release.json ve /api/health/live bu oturumda doğrudan erişilemedi.
- Firebase yönlendirme yayını 49998543772 HTTP 429 Hosting storage quota; Render kalite koşusundan ayrıdır. Ücretli yükseltme veya eski sürüm silme yapılmadı.
- 17 Aralık yerleşik bakım 05.28 İstanbul, hedef 04.00, 45/45 uzman sözleşme kontrolü, SQLite integrity ok. Gerçek model ölçümü değil.


## 17 Aralık 2026 · Son merge kesiti

- #1596 768e148, #1598 64e7746, #1600 24e948f: dört zorunlu PR kontrolü başarılı ve merge tamam. Ana dal ve canlı yayın kanıtı ayrı tutulur.
- Render API son doğrulanan live: 52c8784 (dep-dchhsdhksfps73966isg); doğrudan /release.json ve /api/health/live erişimi sağlanamadı. Korumalı workflow manuel dispatch bu bağlantıda yok; doğrudan Render deploy yapılmadı.

## 17 Aralık 2026 — Bu oturumun kanıt kesiti

- #1591 `e4fbe75`, #1592 `6880581`, #1593 `5b3e37d` main'e zorunlu dört kontrolden sonra birleşti. [5b3e37d ana dal CI](https://github.com/umitalgan061-sudo/hafize/actions/runs/49981823967): 339 dosya, 2499/2499 test. #1590'ın kodu #1593'te aynen taşındı; eski PR kapatıldı.
- Render API son live: `52c8784fcac4adfe9c347b9c2ce3b570e2f65481`, dep-dchhsdhksfps73966isg. [Korumalı yayın koşusu](https://github.com/umitalgan061-sudo/hafize/actions/runs/49931411904) başarılı olarak kayıtlı. Yeni main henüz Render'da doğrulanmadı; /release.json ve /api/health/live doğrudan sorguları bu oturumda erişilemedi.
- Yayın, yalnız mevcut gated workflow ile yapılır; Render doğrudan tetiklenmedi. #1594 dört zorunlu kontrolden sonra 9aa4dc0 ile birleşti; yalnız yeniden başlatma test fixture düzeltmesidir, uygulama yayını sayılmaz.
- Fiziksel cihaz sesi ve NVIDIA model kalitesi ölçülmedi.



## 16 Aralık 2026 · İstanbul saati

| Bileşen | Doğrulanan durum |
|---|---|
| Render | [Hafize](https://hafize-free.onrender.com/) · [`5d91638`](https://github.com/umitalgan061-sudo/hafize/commit/5d916385f245b8e361cd8c80d9fab25eddc65f1e) · 09.15.17 · `dep-dch2ocss728c73bnbqgg` |
| Önceki sürüm | `79f615d` · `dep-dcguehk0916s739attm0` |
| Kalite | [Ana dal koşusu](https://github.com/umitalgan061-sudo/hafize/actions/runs/49732861526) · 324 dosyada 2.316 test geçti. Node 24 ve 26, Windows Chromium, tam regresyon başarılı |
| Yayın yolu | [Hafize Render korumalı yayın işi](https://github.com/umitalgan061-sudo/hafize/actions/runs/49690273053/job/153202923832) · Güncel ana dal seçildi, test ve etkin görev kontrolleri uygulandı. Otomatik Render dağıtımı açılmadı |
| Doğrudan kontrol | [release.json](https://hafize-free.onrender.com/release.json) ve [canlı sağlık](https://hafize-free.onrender.com/api/health/live) SHA eşit. Ana sayfa ve yönetim sayfası HTTP 200. Herkese açık sağlık yanıtı sınırlı. Oturumsuz yönetim dizini ve zamanlama API'si HTTP 401 |
| Arayüz | `voice-mode.js`, `hands-free.js`, `hands-free.css`, `sw.js`, `app-shell.js`, `admin-console.js` yerel derlemeyle bayt düzeyinde aynı. PWA önbelleği v285 |
| Yedek | `backup=ok`, `backupProof=verified`. Canlıda son şifreli kopya geri okundu. Geri yükleme canlı veride denenmedi |
| Performans | GitHub üzerinden dört ölçümde ortanca ana sayfa 121 ms, sağlık 119 ms. Açılış 6,2 sn → 6,7 sn. Yayın anı bellek 110 MB → 145 MB (512 MB sınır). Önceki süreç saatlerdir açıktı. Sonraki ölçümde benzer çalışma sürelerini karşılaştır |
| Android | [`7575335` için debug APK](https://github.com/umitalgan061-sudo/hafize/actions/runs/49732122486/artifacts/16968791757), 15 Ocak 2027'ye kadar saklanır. İmza ve sağlama toplamı pakette. Mağaza yayını yok |
| Firebase | [Eski yönlendirme sitesinin yüklemesi](https://github.com/umitalgan061-sudo/hafize/actions/runs/49732861432) Hosting depolama kotası nedeniyle 429 aldı. Mevcut adres `https://hafize-ua.web.app/` Render'a 302 ile yönlendiriyor. Ücretli plan açılmadı, sürümler silinmedi |

Uygulama sürümünden sonraki belge değişiklikleri dağıtım gerektirmez. En son canlı SHA ile ana dal arasındaki farkı incelerken çalışan dosyaları ayrıca kontrol et. Ana dal doğrudan güncellenmez. Yeniden yayın ve geri dönüşte mevcut korumalı iş akışı kullanılır.

[16 Aralık PR, test ve yayın geçmişi](docs/HAFIZE_DEVIR_2026-12-16.md)

## Önceki kontrol noktaları

14 Aralık'ta `930421b` (#1485) yayın işi 49368476701 ile doğrulandı. Önceki `5c9a75c`, `7c75325` ve `02a9a11` sürümlerinin koşuları sırasıyla 49366513536, 49364570711 ve 49361797616. 14 Aralık debug APK'sı `4564d21` üzerinde 49338503267 koşusunda üretilmişti.

### Güncel kayıt — 16 Aralık 2026, 13.22 İstanbul

Render dağıtım kayıtları: `2c77b5e166937d7b658274ea53142ae6315ad3c6` (#1555), `dep-dch64hss728c73c1lo2g`, 13.05.55, live. Ana dal [49770325088](https://github.com/umitalgan061-sudo/hafize/actions/runs/49770325088): dört zorunlu kontrol, 326 dosya, 2370/2370. Firebase koşusu 49770325121 başarısız. Son Render kaydı API tetikleyicisi bildiriyor; bu oturumda tetiklenmedi, korumalı iş akışı kanıtı ve doğrudan `/release.json`/`/api/health/live` yanıtı doğrulanamadı. Yeni Decider takip paketi CI/yayın bekliyor.

### Güncel kayıt — 17 Aralık 2026, canlı sekme model döngüsü

Render ana uygulama `e43914a4d1b99b16823205f7cb588fc44c33c466` (#1621) korumalı yayın iş akışı [50066525063](https://github.com/umitalgan061-sudo/hafize/actions/runs/50066525063) ile yayında; önceki canlı `71d0701`. Açılış 6,9 sn, bellek 144 MB / 512 MB, şifreli yedek çalışıyor. Ana sayfa, kısa sağlık yanıtı ve oturumsuz özel API reddi doğrulandı. Bulut tarayıcı işçisi (hafize-browser-worker) bu değişiklikten etkilenmiyor ve güncellenmedi; döngü sahibin yerel yardımcısında çalışıyor. Geri dönüş: `71d0701` için mevcut yayın iş akışının tek `workflow_dispatch` çalıştırması.

## Güncel kayıt — 25 Aralık 2026

### Ana sürüm

- Main SHA: `fc36a58bccd6e8fa9ca6556b507d1654ae4fa6d4`.
- GitHub Actions kalite: [51780965390](https://github.com/umitalgan061-sudo/hafize/actions/runs/51780965390) — Node 24.21, Node 26.10, full regression, Windows Chromium başarılı.
- Korumalı Render release: [51781215380](https://github.com/umitalgan061-sudo/hafize/actions/runs/51781215380) — başarılı.
- Render service: `hafize-free`, deploy `dep-dcn5jvuk1f9s73fsbing`, SHA `fc36a58...`, durum `live`.
- Release logu: `Doğrulandı: Hafize Render fc36a58... yayında ve /api/health/live yanıt veriyor.`
- Render Free: 512 MB, tek instance, uyku davranışı; kalıcı disk yok, `/tmp` geçici.
- Seçilmiş son 24 saat ERROR/FATAL log sorgusunda ana servis ve browser-worker için kayıt dönmedi. Request/latency metriği boş olduğundan performans SLO'su çıkarılamaz.
- 24 saatlik bellek örnekleminde en yüksek değer 188,747,780 byte (yaklaşık 180 MiB). CPU örnekleri seyrek ve çok düşük; yük testi yerine geçmez.

### Browser worker

Son bilinen live işçi deploy'u `dep-dcltgf61egvs73d7r3o0`, commit `165d83da6c361ed6b7fbb03d63e3508103602b40` (23 Aralık). Worker servisinin `healthCheckPath` alanı boş. Backend/worker Git SHA farkı beklenen durumdur; #1731 ile smoke verifier kaynak fingerprint'lerini karşılaştırır. Ancak gerçek worker `/health` ile backend `/api/browser/versions` cevabını bu denetimde doğrudan alıp karşılaştırma kanıtı elde edilmedi.

### Release sınırları

Bu release, canlı backend SHA'sını ve liveness'i doğrular; gerçek sahip oturumu, model inference, sohbet, memory, task, backup restore, browser automation veya fiziksel cihaz kabulü demek değildir. Geri alma yalnızca mevcut korumalı `hafize-render-release.yml` prosedürüyle yapılmalıdır.

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.


## 28 Aralık 2026 — ses paketi #1743 merge/release durumu
- Main SHA: 589c20778ade3b3e29c6b3f305dfd24fc307f126 (#1743 squash merge).
- PR kalite akışları 52289029030 ve 52289035570 başarılı: Node 24.21.0, Node 26.10.0, full regression, Windows Chromium, typecheck, build, backend smoke ve dependency audit.
- Render Free: service srv-dc1valbl550s73flt7rg, branch main, tek instance, autoDeploy=no, health path /api/health/live.
- Gated release run 52289722008 başarılı tamamlandı. Render deployment dep-dcp4sr6c6qcc73a6magg 28 Aralık 2026 11:57:30Z'de live oldu; deployment commit'i 589c20778ade3b3e29c6b3f305dfd24fc307f126 ile main merge SHA'sı aynıdır.
- Release workflow logu /release.json ve /api/health/live kontrollerini geçti; canlı revizyonun beklenen SHA olduğu doğrulandı.
- Canlı ölçümleri (anonim GET): açılış 9,1 sn, bellek 126 MB / 512 MB, ana sayfa ortanca 137 ms, sağlık ortanca 132 ms, başarı oranı %100, işlev kontrolleri 3/3. Bu değerler sesli sohbet latency ölçümü değildir.
 
## 28 Aralık 2026 — PR #1747 ASR result-state release
- PR #1747 merged squash; merge SHA: 5a6f62a188f228a52ade6e10149cd9ef473cee48.
- CI: PR checks #52296985757 and #52296976333 PASS; main quality #52297339237 PASS. Node 24.21.0, Node 26.10.0, Full Vitest, Windows Chromium, typecheck, modern checks, production build, backend startup smoke and dependency audit all succeeded.
- Render gated release #52297617186 SUCCESS.
- Render service srv-dc1valbl550s73flt7rg remains Free, one instance, autoDeploy=no, Frankfurt; health path /api/health/live.
- Deployment: dep-dcp5jjrtqb8s739rh7bg; LIVE; commit 5a6f62a188f228a52ade6e10149cd9ef473cee48; started 2026-12-28T12:45:03Z, finished 2026-12-28T12:46:09Z.
- Release log: main SHA / live SHA match; /api/health/live, /release.json, home page, concise anonymous health response and anonymous private API denial verified. 3/3 functional checks passed.
- Before/after anonymous GET metrics: homepage p50 151→151 ms; health p50 147→146 ms; startup 7.6→7.5 s; memory 121→148 MB / 512 MB; success 100%→100%; functional checks 3/3→3/3. Not ASR/TTS voice latency.
- Artifact hafize-release-metrics, ID 18050922994, run #52297617186.
