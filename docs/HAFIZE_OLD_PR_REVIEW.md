# Eski açık PR incelemesi (14 Aralık 2026)

Ümit'in 16:32 talimatı: eski PR'lar topluca birleştirilmeyecek; her biri için zaten yapılmış iş, hâlâ gereken iş, çakışma, eskimiş kod, güvenlik riski ve eksik özellik değerlendirilecek; gereken iş güncel `main` üzerine taşınıp test edilecek; kapatılanın nedeni kaydedilecek.

Yöntem (ilk geçiş): her PR'ın kendi eklediği satırlar GitHub'daki farkından alındı ve güncel `main` (`23319e9`) dosyalarıyla karşılaştırıldı. "main'de" oranı, PR'ın eklediği anlamlı satırlardan kaçının `main`'de birebir bulunduğunu gösterir. Bu oran tek başına karar değildir; düşük oranlı bir PR'ın işi başka bir yoldan yapılmış olabilir. Her satır, PR'a dokunulmadan önce elle incelenecek.

| PR | Konu | main'de | İlk değerlendirme | Karar |
|---|---|---|---|---|
| #1390 | Upstash arka plan komutlarını azaltma | %100 | Üç değişikliğin üçü de `main`'de. | **Kapatıldı**, nedeni PR'a yazıldı. |
| #1359 | Retake R26 yayını (Firebase) | %0 | Hafize değil, Retake (başka bir üretim uygulaması). | Bekliyor: kapsam ve risk Ümit'e bildirilecek, birleştirilmeyecek. |
| #1328 | Yönetici menüsü, giriş denetimi zamanı, izinli konum gösterimi | %37 | Konum gösterimi kişisel veri; kalan kısım taşınmalı mı incelenecek. | İncelenecek. |
| #1315 | Adobe PDF Services (yalnız sahip) | %3 | Yeni dış hizmet ve anahtar gerektiriyor. Adobe'nin ücretsiz kotası ölçülmeden açılmamalı. | Bekliyor: yeni hizmet ve izin, Ümit'in kararı. |
| #1286 | Geliştirme yanıtlarını kısa tutma | Kısmen | Main istemci tarafında kuyruk ve devam metinlerini zaten kısalttı. Kalan kısım sunucudaki ayrıntılı GitHub kanıtını sohbetten kaldırır. | Ümit'in tercihi bekleniyor: kısa özet mi, ayrıntılı kanıt mı. Açık bırakıldı. |
| #1283 | Model güvenilirliği ve test bütünlüğü | Kısmen | Python test koruması #1475 ile taşındı (silinen test, kaldırılan sabit doğrulama, yalnız `assert True` olan test). Aday yarışında süre aşımı ayrımı ve inceleyici geçerliliğine göre yönlendirme, değişen kodla yeniden incelenecek. | Açık; kalan iki parça Zekâ motoru işinde. |
| #1278 | Hayvan 3B hareketi | Ertelendi | Tek seferlik hareket kliplerini olay penceresine bağlıyor; üretimde 3B model kaydı boş olduğu için bugün görünür etkisi küçük. İşaretçi takibi düzeltmesi 2.5D görünümü etkiler. | Açık kalıyor, düşük öncelik. 3B model eklenince veya hayvan görünümü işi açılınca taşınacak. |
| #1272 | Windows ekran imleci (TASLAK, BEKLET) | %0 | Uç nokta güvenlik incelemesi isteniyor; başlığı kendisi "HOLD". | Bekletiliyor, dokunulmadı. |
| #1271 | Kapsamlı CI kanıtı | %4 | Doğrulanmış teslim (madde 5) ile ilgili. | Taşınacak aday. |
| #1255 | Türkçe çoktan seçmeli soru güvenilirliği | %0 | Hâlâ gerekliydi. | **Taşınıyor: #1466.** Canlı model doğruluğu henüz ölçülmedi. |
| #1135 | Render yayınında yarım ajan işlerini koruma | %3 | Hâlâ gerekliydi. | **Taşındı: #1465 birleşti**, #1135 nedeniyle kapatıldı. |
| #1071 | Mevcut geliştirme dalını koruma, yarım işi kurtarma | %76 | main'de daha kapsamlı kurtarma akışı var. | **Kapatıldı**, neden PR'da. |
| #1066 | Render deploy hook ile yayın | %76 | main'de render hedefi canlı SHA ve sağlık kontrolüyle; elle yayın kapılı iş akışıyla. | **Kapatıldı**, neden PR'da. |
| #1057 | Açık PR ve yayın komutlarını yönlendirme | %53 | main'de parseExplicitReleaseCommand ile var; PR'daki firebase hedefi Render kararıyla örtüşmüyor. | **Kapatıldı**, neden PR'da. |
| #1038 | GitHub geliştirme parametre hatalarını kurtarma | %64 | main'de daha gelişmiş ipuçları ve yazım öncesi onarım var. | **Kapatıldı**, neden PR'da. |
| #1100 | GitHub kanıtı | Taşındı | Var olan PR veya birleştirme bu turda yapılmış gibi gösteriliyordu; dal kapsamı eksikti. | #1474 ile taşındı, kapatıldı. |
| #1015 | Tarayıcı kalite denetimi | Taşındı | Mobil/tablet/masaüstü görünüm ve salt okunur kalite denetimi eksikti; oturuma özel yükleme olayı, otomatik dal adı ve araç başına argüman sınırı zaten main'deydi. | #1484 ile taşındı, kapatıldı. |
| #1006 | iOS imleç ve Borsa yayın teşhisi | Kısmen taşındı | Telefonda sohbet açılınca veya yanıt gelince klavyenin kendiliğinden açılması düzeltildi. VisualViewport ve doğal imleç zaten main'deydi; Borsa adres sırası ve PWA sürüm artışı güncel main'e uymuyor. | #1485 ile taşındı, kapatıldı. |
| #974 | V11 canlı doğrulama | Kapatıldı | Zamanlama API'si sahip oturumunu zaten kabul ediyor; arka uç duman testi ve her Render yayınındaki SHA ve işlev denetimi main'de. | Taşınacak bir şey kalmadı, kapatıldı. |
| #916 (taslak) | Klasik arayüz | %62 | Görünüm geçişi düğmesi ve `data-hafize-layout` main'de yok; varsayılan görünümü değiştirir. | Bekliyor: arayüz kararı. |
| #915 (taslak) | Firebase site kurtarma | %4 | Ümit'in 12:20 kararı: eski site kalıyor, yalnız dal akışı durdu. | İncelenecek; büyük olasılıkla eskidi. |
| #914 (taslak) | Kamera oturumu güvenliği | %78 | Davranışların tümü main'de daha gelişmiş haliyle var; yalnız belge eksikti. | **Kapatıldı**; belge `docs/VOICE_ASSISTANT.md`'ye eklendi. |
| #909 (taslak) | GitHub CI paneli | %78 (belge ve test hariç) | `lib/github-app-ci.ts` ve panel main'de yok; özellik eklemesi. | Bekliyor: paket 2 sonrası değerlendirilecek. |
| #906 (taslak) | GitHub App kimliği | %37 | Yeni GitHub App izni gerektiriyor. | Bekliyor: yeni hassas izin, Ümit'in kararı. |

Hiçbir PR topluca birleştirilmedi. Bir PR'ın işi taşındığında yeni PR numarası ve kapatma nedeni bu tabloya yazılacak.
