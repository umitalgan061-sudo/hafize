# Eski açık PR incelemesi (14 Aralık 2026)

Ümit'in 16:32 talimatı: eski PR'lar topluca birleştirilmeyecek; her biri için zaten yapılmış iş, hâlâ gereken iş, çakışma, eskimiş kod, güvenlik riski ve eksik özellik değerlendirilecek; gereken iş güncel `main` üzerine taşınıp test edilecek; kapatılanın nedeni kaydedilecek.

Yöntem (ilk geçiş): her PR'ın kendi eklediği satırlar GitHub'daki farkından alındı ve güncel `main` (`23319e9`) dosyalarıyla karşılaştırıldı. "main'de" oranı, PR'ın eklediği anlamlı satırlardan kaçının `main`'de birebir bulunduğunu gösterir. Bu oran tek başına karar değildir; düşük oranlı bir PR'ın işi başka bir yoldan yapılmış olabilir. Her satır, PR'a dokunulmadan önce elle incelenecek.

| PR | Konu | main'de | İlk değerlendirme | Karar |
|---|---|---|---|---|
| #1390 | Upstash arka plan komutlarını azaltma | %100 | Üç değişikliğin üçü de `main`'de. | **Kapatıldı**, nedeni PR'a yazıldı. |
| #1359 | Retake R26 yayını (Firebase) | %0 | Hafize değil, Retake (başka bir üretim uygulaması). | Bekliyor: kapsam ve risk Ümit'e bildirilecek, birleştirilmeyecek. |
| #1328 | Yönetici menüsü, giriş denetimi zamanı, izinli konum gösterimi | %37 | Konum gösterimi kişisel veri; kalan kısım taşınmalı mı incelenecek. | İncelenecek. |
| #1315 | Adobe PDF Services (yalnız sahip) | %3 | Yeni dış hizmet ve anahtar gerektiriyor. Adobe'nin ücretsiz kotası ölçülmeden açılmamalı. | Bekliyor: yeni hizmet ve izin, Ümit'in kararı. |
| #1286 | Geliştirme yanıtlarını kısa tutma | %0 | Hâlâ gerekli olabilir. | Taşınacak aday. |
| #1283 | Model güvenilirliği ve test bütünlüğü | %7 | Ajan yarışı ve Python test koruması; Zekâ motoru (madde 5) ile örtüşüyor. | Taşınacak aday. |
| #1278 | Hayvan 3B hareketi | %4 | Özellik, öncelik düşük. | İncelenecek. |
| #1272 | Windows ekran imleci (TASLAK, BEKLET) | %0 | Uç nokta güvenlik incelemesi isteniyor; başlığı kendisi "HOLD". | Bekletiliyor, dokunulmadı. |
| #1271 | Kapsamlı CI kanıtı | %4 | Doğrulanmış teslim (madde 5) ile ilgili. | Taşınacak aday. |
| #1255 | Türkçe çoktan seçmeli soru güvenilirliği | %0 | Kullanıcıya doğrudan yarar. | Taşınacak aday. |
| #1135 | Render yayınında yarım ajan işlerini koruma | %3 | Yayın sırasında veri kaybını önler. | Taşınacak aday (öncelikli). |
| #1100, #1071, #1066, #1057, #1038 | GitHub kanıtı ve yayın yolu | %0–76 | Yayın artık GitHub Actions iş akışıyla; Render "deploy hook" yolu eskimiş olabilir. | İncelenecek; eskiyenler nedeniyle kapatılacak. |
| #1015 | Tarayıcı kalite denetimi | %6 | Paket 3 (tarayıcı) ile ilgili. | Taşınacak aday. |
| #1006 | iOS imleç ve Borsa yayın teşhisi | %6 | Kısmen başka işlerle örtüşüyor. | İncelenecek. |
| #974 | V11 canlı doğrulama | %37 | Canlı doğrulama artık sürüm iş akışında. | İncelenecek. |
| #916 (taslak) | Klasik arayüz | %62 | Büyük bölümü `main`'de. | İncelenecek. |
| #915 (taslak) | Firebase site kurtarma | %4 | Ümit'in 12:20 kararı: eski site kalıyor, yalnız dal akışı durdu. | İncelenecek; büyük olasılıkla eskidi. |
| #914 (taslak) | Kamera oturumu güvenliği | %78 | Kalan satırlar zaman aşımı ve eski yanıt koruması. | Taşınacak aday. |
| #909 (taslak) | GitHub CI paneli | %78 | Büyük bölümü `main`'de. | İncelenecek. |
| #906 (taslak) | GitHub App kimliği | %37 | Yeni GitHub App izni gerektiriyor. | Bekliyor: yeni hassas izin, Ümit'in kararı. |

Hiçbir PR topluca birleştirilmedi. Bir PR'ın işi taşındığında yeni PR numarası ve kapatma nedeni bu tabloya yazılacak.
