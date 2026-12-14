# Ücretsiz kaynak denetimi (14 Aralık 2026)

Amaç: Hafize'nin yalnız ücretsiz kotalarla çalıştığını ve hiçbir iş akışının
kendiliğinden ücretli kaynak açmadığını kanıtla göstermek. Bu denetim hiçbir
ayarı değiştirmedi; yalnız depo dosyalarını, GitHub Actions geçmişini ve
sağlayıcıların herkese açık fiyat sayfalarını okudu.

## Sonuç

Kod tarafında ücretli kaynak açan otomatik bir yol yok. Tek gerçek risk
Render'ın kota aşımında **ödeme yöntemi tanımlıysa** fatura kesebilmesi; bu
yalnız Render Billing ekranından görülebilir ve Ümit'in kontrol etmesi gerekir.

## Kaynak kaynak

| Kaynak | Plan / ayar | Ölçülen kullanım | Risk |
|---|---|---|---|
| Render `hafize-free` | `plan: free`, `autoDeployTrigger: off`, tek instance, disk/veritabanı yok (`render.yaml`) | 1–14 Aralık: 30 gerçek yükleme; her biri GitHub tarafında 2 dakikadan kısa sürdü, yani Render derlemesi en çok yaklaşık 45 dakika | Hobby planında aylık 500 derleme dakikası ve 5 GB bant genişliği dahil; aşımda 1.000 dakika için 5 $ ve GB başına 0,15 $. Ödeme yöntemi yoksa Render ücret almaz, yeni derlemeleri ay sonuna kadar durdurur. |
| Render boş kalma | Ücretsiz instance 15 dk trafik olmazsa uyur | `proactive-watch-wake.yml` saatte bir uyandırır (≈ ayda 360 saat taban) | Çalışma alanı başına aylık 750 ücretsiz saat. Aynı Render çalışma alanında başka ücretsiz servis açılırsa toplam aşılabilir; o zaman servis ay sonuna kadar askıya alınır, ücret çıkmaz. |
| GitHub Actions | Depo herkese açık | Windows dahil standart çalıştırıcılar herkese açık depolarda ücretsiz | Yok. Özel depoya çevrilirse dakika kotası başlar. |
| Upstash Redis | Free (kullanıcı kararı) | Aylık komut kotası doldu, 1 Ocak 2027'de yenilenir | Ücretsiz planda aşım faturası yok; istekler reddedilir. Kod ücretli plana geçmez. |
| NVIDIA API | Anahtar yalnız Render'da | Canlı anahtar olmadan ölçülemedi | Ücretsiz ve sınırsız varsayılmıyor; ölçüm açık kalem. |
| Firebase Hosting (eski site) | `firebase-hosting-live.yml` main'e `public/**` değişikliklerinde yükler | Eski siteyi koruma kararı gereği çalışıyor | Spark planında yükleme ücretsiz. Proje Blaze'e geçirilirse bant aşımı faturalanır. |
| Google Cloud Run | `hafize-cloud-run-backend.yml` yalnız elle tetiklenir | Hiç çalıştırılmamış | Elle çalıştırılmadıkça kaynak açmaz. Çalıştırmayın: Cloud Run faturalandırma ister. |
| Modal ve model deposu | `hafize-modal-connection.yml`, `hafize-model-storage.yml` yalnız elle veya kendi dosyaları değişince | Son çalışma 30 Kasım | Elle tetiklenmedikçe çalışmaz. |

## Uygulanan kural (bu denetimden sonra)

- Render yüklemeleri toplu yapılır: aynı gün birden çok PR birleşse de
  çalışan kodu değiştiren son main sürümü gün içinde en çok birkaç kez
  yüklenir. Belge veya test değişikliği tek başına yükleme başlatmaz
  (`scripts/render-release-plan.mjs`, `NO_RUNTIME_CHANGE`).
- Aylık 500 derleme dakikasının yarısına yaklaşılırsa yükleme yalnız
  güvenlik düzeltmelerine ayrılır.

## Ümit'in kontrol etmesi gerekenler

1. Render → Billing: kayıtlı ödeme yöntemi varsa **harcama limiti**
   (spend limit) tanımlı mı? Limit sıfırsa kota aşımında ücret yerine
   derlemeler durur.
2. Firebase konsolu: `hafize-ua` projesi Spark (ücretsiz) planında mı?

Kaynaklar: Render ücretsiz plan belgesi (render.com/docs/free), Render fiyat
sayfası (render.com/pricing), GitHub Actions çalışma geçmişi.
