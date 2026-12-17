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

### Ortak canlı sekme ve kontrol devri (17 Aralık)

Hafize ile sen aynı Chromium sekmesini sırayla kullanırsınız. Paneldeki görüntü, senin tıklaman ve yazman, Hafize'nin okuma ve yazma adımları aynı yardımcı süreçteki aynı sayfa nesnesine gider. Şimdilik yalnızca ağa çıkmayan test sayfası (`hafize-test:sehir-arama`) açılır; Kent Rehberi kısıtı ve bulut işçisi değişmedi.

1. Node 24 ile aynı bilgisayarda `node browser-worker/local-companion.mjs --handoff-test` çalıştır. Boş tarayıcı panelinde **Yerel motoru bağla** ile eşleştir. Kod sohbete yazılmaz.
2. **⋯ → Devir testini başlat**. Hafize sayfayı okur, şehir alanına “Ankara” yazar ve göndermeden bekler. Üstteki şerit “Kontrol Hafize’de” der.
3. **Kontrolü devral**. Şerit “Kontrol sende” olur. Görüntüde alana tıkla, **Sona** ve **Sil ←** ile metni sil, “Canlı sayfaya yaz” alanından yeni şehri yaz, **Tab** ve **↓** ile filtreyi değiştir.
4. **Hafize’ye geri ver**. Hafize eski görüşünü kullanamaz; sayfayı yeniden okur, senin yazdığını görür ve değiştirmez. Arama için onay ister. **Aramayı onayla** bir kez gönderir, sonuç başlığı doğrulanır. **Durdur** sekmeyi kapatır.

Protokol (yerel yardımcı, `sharedTab: 1`):
- `control`: `take`, `return`, `approve`, `deny`. `take` çalışan bir Hafize adımını beklemez, hız sınırına takılmaz ve kontrol kuşağını (generation) artırır. Bekleyen ve yolda olan Hafize komutları `BROWSER_CONTROL_CHANGED` ile düşer.
- `agent`: yalnız `observe`, `type`, `select`, `click`, `submit`; hedef `e3` gibi bir referanstır. Serbest JavaScript, seçici, URL, CDP veya kabuk yok. Her komut oturum, kuşak, belge revizyonu, tekil işlem kimliği ve en çok 15 saniyelik süre taşır. Eski revizyon `BROWSER_STALE_DOCUMENT`, süresi geçmiş komut `BROWSER_COMMAND_EXPIRED` alır. Aynı işlem kimliği aynı yanıtı döndürür, işlem tekrar yapılmaz.
- Form gönderen düğme yalnız `submit` ile ve sahibin bu revizyona bağlı, 30 saniyelik onayıyla çalışır. Sonuç belirsizse `BROWSER_ACTION_OUTCOME_UNKNOWN` döner, otomatik tekrar yoktur.
- Kontrol sendeyken Hafize işlem yapamaz; kontrol Hafize’deyken panelden elle giriş `BROWSER_CONTROL_CHANGED` alır.
- Parola, OTP, kart, CAPTCHA veya kimlik numarası alanı görülen sayfada Hafize yalnız okuyabilir (`BROWSER_PRIVATE_INPUT_REQUIRED`); değer okunmaz.

Bu sürümde Hafize'nin adımları panelde sabit bir gösterimdir. Sohbetteki modelin aynı sekmeyi sürmesi, genel web erişimi ve bulut işçisi güncellemesi ayrı iş olarak açık.

Gerçek Chromium kanıtı: `node tests/real-browser/run.mjs` içindeki “Aynı sekmede devir ve tek gönderim” (20 tur, aynı sayfa nesnesi, bellekteki rastgele değer değişmeden tek gönderim) ve “Yerel panelde manuel devir” senaryoları. Süreler CI özetinde ve PR'da.
