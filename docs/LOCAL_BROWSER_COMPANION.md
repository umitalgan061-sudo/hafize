# Hafize yerel Chromium yardımcısı

Bulut tarayıcısının 512 MiB sınırına takılan Kent Rehberi için, kendi Windows bilgisayarında geçici Chromium açar ve ekranı Hafize paneline aktarır. Harici Chrome sekmesi değildir; gerçek tarayıcı görüntüsü panelde görünür. Henüz genel amaçlı tarayıcı değil.

## Kurulum
1. Windows'ta güncel Node.js 24+ ve Chrome veya Edge kurulu olmalı. GitHub deposunun güncel main sürümünü ayrı bir dizine klonla (mevcut çalışma dizinini değiştirme).
2. İsteğe bağlı bağımsız tanı: `node browser-worker/local-companion.mjs --self-test` komutu yerel sandbox, tıklama ve JPEG üretimini denetler. Normal başlangıçta da bu test yapılır. PowerShell'de depo kökünde `node browser-worker/local-companion.mjs` komutunu çalıştır. Alternatif: `./scripts/start-hafize-local-browser.ps1`. Yönetici yetkisi gerekmez. npm install gerekmez.
3. Terminalin gösterdiği tek oturumluk rastgele 64 karakterlik kodu kopyala. Hafize'nin tarayıcı panelinde Yerel motoru bağla düğmesine bas ve yalnızca oradaki parola alanına yapıştır. Kodu sohbete, e-postaya, GitHub'a veya başka yere gönderme.
4. Tarayıcı yerel ağ erişim izni sorarsa yalnızca kendi Hafize origin'i için izin ver. Windows firewall'da internetten erişim açma. Yerel bağlantı başarılı olmadan bulutun çalıştığını varsayma.
5. Kent Rehberi'ni aç, tıklama/sürükleme/tekerlek ile kontrol et. Yardımcı uygulama ve PWA aynı bilgisayarda çalışmalı. Telefon kendi loopback adresine bağlanır; bilgisayarın yerel motoruna telefon üzerinden erişim sağlanmaz.
6. Paneli kapatınca eşleştirme silinir; terminalde Ctrl+C ile yardımcı uygulamayı kapat. Uygulamayı yeniden başlatırsan yeni kod gerekir.

## Güvenlik
Sadece 127.0.0.1:18787 adresine bağlanır; tam Host/Origin doğrulaması, dar CORS, özel ağ ön kontrolü, rastgele oturum kodu, istek boyutu ve hız sınırı vardır. Yerel eşleştirme kodu sunucuya veya sohbet geçmişine gönderilmez, tarayıcı kalıcı depolamasına yazılmaz. Uygulama sekmesindeki kod yalnızca kullanıcı tarafından başlatılan geçici bağlantıda bulunur. Yerel Chromium sandbox kapatılmaz, yeni geçici profil kullanılır; ağ istekleri mevcut kısıtlı HTTPS harita alanları ve public-IP egress proxy ile sınırlandırılır. Bu korumalar ağ seviyesinde ayrı bir sandbox/VM garantisi değildir. Mevcut Chrome profili, dosya, kamera, kimlik bilgisi, key entry veya genel komut çalıştırma yetkisi verilmez.

## Sorun giderme
- Node eski: güncel LTS kur, yeniden başlat.
- Chromium bulunamadı: Chrome/Edge kurulumunu doğrula; gerekiyorsa HAFIZE_CHROME_PATH ortam değişkenini kendi yerel kurulumuna ayarla.
- Port dolu: eski yardımcı uygulamayı Ctrl+C ile kapat. Diğer uygulamanın portunu zorla kapatma.
- Yerel ağ erişimi reddedildi: Hafize origin'inin tarayıcı izinlerini kontrol et. Güvenlik bayraklarını kapatma veya tarayıcıyı güvensiz modda çalıştırma.
- Bulut bağlantısına dönmek için Bulut motoruna geç düğmesi; yerel istekler sessizce buluta taşınmaz.
- Görüntü yoksa gerçek hedefin ağ erişimini doğrula. Bu ilk sürümün gerçek Windows/PWA ve harita doğrulaması kurulu bilgisayarda yapılmalıdır.

- `BROWSER_START_TIMEOUT`: yeni geçici profilin `DevToolsActivePort` dosyası ve stderr bildirimi 30 saniye boyunca kontrol edilir. Chrome uzaktan hata ayıklamayı kurumsal ilkeyle kapatmış olabilir. Kuralları değiştirmeden, izin veriliyorsa kurulu Edge'i `HAFIZE_CHROME_PATH` ile seçerek bağımsız `--self-test` çalıştır. Güvenlik korumasını kapatma.

## Kurum BT onaylı sabit Kent Rehberi adresi
Varsayılan public-IP koruması aynen sürer. Kurum BT bir RFC1918 IPv4 adresinin Kent Rehberi HTTPS servisi için kullanılmasını açıkça onayladıysa yerel yardımcıyı `node browser-worker/local-companion.mjs --approved-map-ip=ONAYLI_IP` ile başlat. IP'yi kurum BT'den doğrula; otomatik olarak DNS sonucunu yetkilendirme. Yalnızca tam Kent Rehberi alan adı, HTTPS/443 ve tek onaylı IP; DNS değişirse veya karışık yanıt dönerse bağlantı reddedilir. Loopback, link-local, metadata, diğer özel adresler, CIDR, başka alan adları, TLS hatalarını yok sayma ve bulut üzerinden kurum ağına erişim desteklenmez. Eşleştirme kodu yalnızca yerel panelde kullanılmalı. Haritayı açma yetkisi veya ağ politikası onayı bu yazılım tarafından verilmez.

## Windows arka plan motoru
Eski terminal motorunu Ctrl+C ile durdur. Depo kökünde `./scripts/hafize-local-browser-background.ps1 -Action Install` çalıştır. Kurum BT tarafından ayrıca onaylanmış sabit IP gerekiyorsa aynı komuta `-ApprovedMapIp ONAYLI_IP` ekle; DNS sonucunu otomatik yetkilendirme. Görev yalnızca mevcut Windows kullanıcısı oturum açtığında, yükseltilmemiş yetkiyle çalışır. Bilgisayar kapalı/uykuda veya kullanıcı oturumu kapalıyken çalışmaz. Hata sonrası Görev Zamanlayıcı yeniden başlatır; beş dakikalık tetik ve IgnoreNew eşzamanlı kopyaları engeller. Windows/kurum betik veya görev politikası engellerse BT onayı gerekir; politikayı atlatma.
- `./scripts/hafize-local-browser-background.ps1 -Action Status`: durum (kod yok).
- `./scripts/hafize-local-browser-background.ps1 -Action Code`: geçerli eşleştirme kodunu panoya kopyalar. Sadece Hafize paneline yapıştır ve panoyu temizle. Kod yerel kullanıcıya bağlı DPAPI ile şifrelenir; web depolamasına, loglara veya sunucuya yazılmaz. Motor yeniden başlarsa yeni kod gerekir.
- `-Action Stop`: görevi devre dışı bırakır ve durdurur. `-Action Start`: yeniden etkinleştirir. `-Action Uninstall`: görevi kaldırır.
- Görev kaydından sonra depo dizinini taşımayın; güncellemek için görevi durdurup `git pull --ff-only`, ardından başlatın. Kurulum Node.js ve Chromium öz testini çalıştırır. Normal Chrome profili kullanılmaz.

### Metin ve tam tarayıcı
Yerel Chromium görüntüsündeki klavye düğmesi, kullanıcının seçtiği normal alanlara kısa metin yazma ve sınırlı gezinme tuşları sağlar. Bulut motorunda klavye kapalıdır. Parola, OTP, ödeme alanı ve iframe klavyesi engellenir; bu tanı hassas alanların tamamını saptayamaz. Parola veya diğer hassas verileri panelde yazma. Üç nokta menüsündeki Tam tarayıcı (oturum aç) seçeneği cihazın gerçek tarayıcısında açar; oturum, parola yöneticisi, indirme ve site izinleri cihaz tarayıcısında yönetilir. Bu harici pencere Hafize tarafından izlenmez. Arka plan görevi --quiet ile rutin işlem çıktısını üretmez ve terminal kaydı biriktirmez; Windows olay ve görev kayıtlarını silmez.

### Çevrimdışı kontrol devri deneyi (17 Aralık)

1. Node 24 ile aynı bilgisayarda `node browser-worker/local-companion.mjs --handoff-test` çalıştır. Boş tarayıcı panelinde **Yerel motoru bağla** ile eşleştir. Kod sohbete yazılmaz.
2. **⋯ → Devir testini başlat** veya “Tarayıcı devir testini başlat” komutunu kullan. Ankara gönderilmeden bekler. **Kontrolü devral** ile şehir ve filtreyi düzenle.
3. **Hafize’ye geri ver** ile düzenlemeyi aynı Chromium formuna uygula. Özeti kontrol et. **Aramayı onayla** yalnız bu çevrimdışı formda bir kez çalışır. **Durdur** yerel oturumu sonlandırır. Bayraksız yeniden başlatmak deneyi kapatır.

#1616 (5d011f8) işçi akışı. Yerel protokol 1 üzerinde isteğe bağlı handoffTest 1. Eski yardımcıda seçenek gizli. Harita, hesap girişi, model erişimi, genel site kontrolü veya telefondan bilgisayar eşleştirmesi sağlamaz. Form değerleri yalnızca örnek şehir olmalı. Görüntü her eylem sonrası alınır. Bağlantı kaybında otomatik tekrar yok. Kesintide yetim sayfa boşta kalma süresi sonunda temizlenir.

Depo kökünden tests/real-browser bağımlılıklarını kurup `node tests/real-browser/run.mjs` çalıştır. Linux Chromium 143, 20 sıcak turda yardımcı HTTP yanıtı p50/p95 ms olarak ilk kare 62/93, devir 28/31, düzenleme 34/38, geri verme 33/36, onay 32/34. Yanıtlar ortalama 170747 bayt/tur. Bu örneklem ekran boyamasını ve bulut süresini kapsamaz. Windows ve Linux motor CI sonuçları #1616 üzerinde ayrı. Fiziksel cihaz ve canlı kabul açık.
