# Hafize ilerleme kaydı

## 21 Aralık 2026 · Canlı site taraması ve küçük sayfa düzeltmeleri

- Canlı sitede giriş ekranı, gizlilik, koşullar, stüdyo, dosya analizi, görev planı ve üye sayfası telefon genişliğinde gezildi. Sohbet, ayarlar ve görevler Google girişi gerektirdiği için bu taramada açılmadı; sahibin hesabıyla giriş yapılmaz.
- Dosya analizi: `1.234,5` ve `920.890` gibi binlik ayırıcılı Türkçe sayılar "sayısal olmayan" sayılıp atlanıyordu; artık doğru okunuyor (`parseTableNumber`). Sayısal sütun ve gruplama sütunu veriye bakarak seçiliyor, tablonun altına "Genel toplam" satırı eklendi (Excel'e de), indirme düğmeleri tablo yokken kapalı.
- Stüdyo: Türkçe sesler listenin başında ve varsa otomatik seçiliyor; cihazda Türkçe ses yoksa bunu söylüyor.
- Görev planı: her adımın hangi adımları beklediği yazılıyor.
- Gizlilik ve koşullar sayfalarında üstteki "Gizlilik" ve "Koşullar" bağlantıları bitişik görünüyordu; aralık eklendi.
- Statik tarama: sayfalardaki iç bağlantılarda ve öğe kimliklerinde kırık bulunmadı.

## 21 Aralık 2026 · Sesli sohbette hızlı küçük ses (Zerre, 8,5 MB, internetsiz)

- Seçili ses yavaşsa (indirilen büyük Piper sesi veya NVIDIA sunucu sesi) sesli sohbet yanıtları artık 8,5 MB'lık Apache-2.0 lisanslı Zerre sesiyle okunuyor. Zerre yoksa sesli sohbet açıldığında arka planda bir kez indiriliyor; o sırada seçili ses konuşuyor.
- Ayarlardaki önizlemeler ve sohbet dışındaki Seslendir seçili sesi kullanmaya devam ediyor. Sesli sohbet ayarlarındaki "Hızlı küçük ses" anahtarı özelliği kapatıyor.
- Birkaç MB'lık bir Türkçe sohbet modeli bulunamadı; araştırma ve sonraki adımlar HAFIZE_MASTER_PLAN.md içinde.
- Cihazda doğrulanmadı: iPhone'da ilk sesin ne kadar hızlandığı sahibinin denemesini bekliyor.

## 21 Aralık 2026 · NVIDIA NVCF DEGRADED hatasında model bazlı fallback

- Canlı olayın kök nedeni doğrulandı: `nvidia/nemotron-3-ultra-550b-a55b` için NVIDIA NVCF, HTTP 400 ile `DEGRADED function cannot be invoked` döndürüyor. Bu, kullanıcı isteğinin hatalı olmasından değil, ilgili hosted function'ın çağrılamaz durumda olmasından kaynaklanıyor.
- `lib/model-router.ts` artık hem OpenAI biçimli `error` zarfını hem NVIDIA NVCF Problem Details (`type/title/status/detail`) yanıtını okuyor. Yalnızca açık DEGRADED işareti model arızası olarak sınıflandırılıyor; başka HTTP 400 hataları otomatik fallback'e dönüştürülmüyor.
- DEGRADED model iki dakika model-bazlı karantinaya alınıyor; konuşma geçmişi ve araç şemaları korunarak sıradaki yapılandırılmış model deneniyor. Tüm modeller yakın zamanda arızalanmışsa mevcut iki-model probe sınırı korunuyor. Ham sağlayıcı ayrıntısı loglara yazılmıyor.
- Regresyonlar eklendi: NVCF üst-seviye hata biçimi, iki ardışık DEGRADED model, bilinmeyen NVCF 400'ünün terminal kalması, karantina ve fallback. CI ve canlı yayın kanıtı merge/yayın sonrasında eklenecek.

## 20 Aralık 2026 · Sesli sohbette anında yanıt

- Sorun: sesli sohbette en basit soru bile ("saat kaç", "teşekkürler", "Everest kaç metre") araçlı ajan hattına gidiyor, ekranda uzun süre "yanıt hazırlanıyor" kalıyordu.
- Cihazda anında yanıt (`public/typed/voice-instant-answer.ts`): saat, bugünün/yarının/dünün tarihi ve günü, bir tarihe kaç gün kaldığı veya geçtiği, kesin hesap (üs, kök, kalan, faktöriyel dahil) ve sabit sohbet yanıtları (seslenme, "beni duyuyor musun", "teşekkürler", "görüşürüz") modele gitmeden telefonda üretiliyor; internet olmadan da çalışıyor.
- Kısa ve kalıcı genel bilgi soruları ("fotosentez nedir", "İstiklal Marşı'nı kim yazdı", "en büyük gezegen hangisi") sesli sohbette araçlı ajan yerine hızlı sohbet yoluna gidiyor. Güncel (bugün, fiyat, haber, makam sahipleri, skor), kişisel (benim, hafıza, takvim, e-posta) ve araç isteyen sorular eski yolda kalıyor.
- Sahibin bahsettiği USB'ye kurulan internetsiz araç (`tools/question-practice`, USB Question Assistant) Windows bilgisayarda çalışan ayrı bir OCR ve model aracıdır; Render'daki sunucu ve iPhone ona ulaşamaz. Telefonda internetsiz yanıt bu yüzden cihazın kendi bildiği gerçeklerle sınırlı tutuldu; iPhone tarayıcısında büyük bir dil modeli çalıştırmak (yaklaşık 1–2 GB indirme, Safari WebGPU) güvenilir olmadığı için eklenmedi.
- Testler: `voice-instant-answer.test.ts`, `voice-fast-conversation.test.ts`. Gerçek iPhone'da gecikme ölçümü kullanıcı müdahalesi bekliyor.

## 20 Aralık 2026 · ULTIMATE Paket 2: görev karmaşıklığına göre model seçimi (ilk adım)

- Sorun: NVIDIA yolunda "merhaba", "teşekkürler" gibi araçsız düz sohbet satırları da her zaman en büyük modelle (Nemotron Ultra) başlıyordu; yavaş ve ücretsiz kotayı gereksiz harcıyor.
- Değişiklik: istek anlama "hızlı" dediği araçsız turlar hızlı modellerle başlıyor; başarısız olurlarsa zincirin tamamı arkada (`lib/model-router.ts`, `server.ts`). Araçlı istekler, uzman ajanlar, ses şeridi ve kişinin seçtiği model değişmedi.
- Test: `lib/model-router.test.ts` (dört senaryo). Canlı gecikme kazancı sahip oturumu gerektirdiği için ölçülmedi; denemeler `lane: 'light'` ile kayda geçiyor, ölçüm yönetimdeki çalışma kanıtından okunabilir.

## 20 Aralık 2026 · ULTIMATE Paket 1, ikinci tur: Türkçe anlama

- Üçüncü geliştirme turu: 100 yeni cümle (ilk ölçüm 84/100) yazıldı ve `turkish-routing-dev-v2.json`'a eklendi (toplam 343, şimdi %100).
- Kural sınıflandırıcısı: şehir trafiği, sefer saatleri, puanlar, gündem, yeni çıkan/açılan yerler, en ucuz; hafta sonu kar ve UV indeksi; kısa kollu/şort giyme; "not sil", "ileride kullanmak için sakla"; dilekçe, açıklama ve sade dil istekleri metin işi sayılıyor.
- İstek anlama hattında (sunucunun gerçekten kullandığı yol) üç hata kaynağı: "hava tahmini nedir" genel bilgi sayılıp hava aracından düşüyordu; yazım düzeltici "dertleşelim"i "derleşelim" (kod) yapıyordu; Türkçe harfleri atılmış metinde "not alırım" hafıza kuralına takılıyordu.
- Kilitli bağımsız küme: %90,9 → **%91,7** (taze 221 cümle %91,4), kaçanlara bakılmadan. Eski havuz %98,5; istek anlama test kümesinde gerileme yok. %95 hedefi hâlâ tutmuyor; kalan hatalar kural kelimesi taşımayan genel sorularda ve bağlamsız kısa cümlelerde. Test tabanları %91 (bağımsız) ve %99 (geliştirme).

## 20 Aralık 2026 · Next-Gen programı: Aşama 0 denetimi ve Paket 1

Main: 526da5a (canlı, doğrulandı). Açık PR'ların tamamı sahibin eski dalları (#1359, #1328, #1315, #1286, #1278, #1272, #1271, #916, #915, #909, #906); hiçbirine dokunulmadı.

| Alan | Durum | Kanıt / eksik |
|---|---|---|
| Sohbet, streaming, NVIDIA + Groq zinciri ve bütçeleri | Tamamlandı, canlıda çalışıyor | Model erişimi yönetimdeki ölçüm düğmesiyle sahip oturumunda ölçülüyor; modeller arası kalite karşılaştırması yok |
| Model kataloğu ve laboratuvar (Aşama 8) | Kısmen tamamlandı | Erişim ve hız ölçümü var; Türkçe/akıl yürütme/tool-calling karşılaştırma testi ve otomatik yönlendirme önerisi yok |
| Uzman görev grafiği (Aşama 2) | Kısmen tamamlandı | `dependsOn`, rapor sentezi, çağrı bütçesi var; kalıcı grafik saklama ve kaldığı yerden genel devam açık |
| Görev çalışma alanı (Aşama 3) | Entegrasyonu eksik | Görev durum sözlüğü (`task-lifecycle.ts`) var; tek ekranlı görev kartı, araç çağrısı izleme ve duraklat/iptal arayüzü bu turda incelenmedi |
| Canlı sekme / yerel yardımcı (Aşama 4) | Kodlandı, kullanıcı müdahalesi gerekiyor | Sahibin bilgisayarındaki yardımcının güncellenmesi bekleniyor; bulut işçisi yalnız Kent Rehberi (5a441be) |
| Hafıza ve şifreli yedek (Aşama 5) | Yedek canlıda doğrulandı; hafıza kalıcılığı kısmen | Her yayında son kopya Render'da geri okunuyor; SQLite /tmp'de, uyku sonrası yedekten birleştirme ile kurtarılıyor |
| Sesli sohbet (Aşama 6) | Kodlandı, gerçek cihazda doğrulanmadı | #1689–#1691 canlıda; iPhone hoparlöründe denenmesi kullanıcı müdahalesi |
| Gece bakımı 04.00 ve kaçırılan görev telafisi (Aşama 7) | Kodlandı, canlıda doğrulanmadı | Render uykudayken çalışma kanıtı toplanmadı |
| Android | Kısmen tamamlandı, kullanıcı müdahalesi gerekiyor | İmzalı debug APK var; üretim imzası ve fiziksel cihaz kabulü bekliyor |
| Upstash ücretsiz kullanım (Aşama 9) | Kısmen tamamlandı | Devre kesici ve önbellekler var; kota dolunca özel API'ler 503 (bulgu 4, açık) |
| Dosya üretimi (Excel, Word, PDF, PowerPoint, CSV, GeoJSON/KML) | Kodlandı ve testli, canlıda sahip oturumuyla denenmedi | 18–19 Aralık PR'ları |
| Türkçe niyet yönlendirme (Aşama 10) | Hedefin altında | Bağımsız ölçüm %90,9 (hedef %95), aşağıda |

**Paket 1 · Bağımsız Türkçe yönlendirme ölçümü.** 18 Aralık havuzunun "holdout" bölümü (%95,7) ayar sırasında kaçanları görüldüğü için artık bağımsız değildi. 230 yeni cümle (`tests/eval/turkish-routing-holdout-v2.json`) kural değişikliğinden önce yazılıp SHA-256 ile kilitlendi; ilk ölçüm **%85,2** çıktı, yani önceki rakam iyimserdi. Kurallar yalnız ayrıca yazılan 243 cümlelik geliştirme kümesinin (`turkish-routing-dev-v2.json`) kaçanlarına bakılarak genelleştirildi; bağımsız kümenin kaçanları hiç listelenmedi (betik yalnız `--show-v2-misses` ile gösterir). Sonuç: bağımsız küme **%90,9** (eski havuzla rastlantısal olarak ortak 9 kısa cümle çıkarılınca %90,5), geliştirme kümeleri %99,6, eski havuz %98,3, istek anlama test kümesinde (tr-holdout-5) main dalına göre bir doğru fazla. Eklenenler: telefon ayarları ve medya komutları, yakın kişiyi arama kalıpları, gökyüzü ve tahmin soruları, Hafize'nin ne bildiğini sorma, bilet/maç/eczane aramaları, sayfa içinde gezinme, soru ekleri (hangisi, neler, kaçtır), metin işleri ve tek harf düşmesi ya da yer değiştirmesinde tetik kelime onarımı (gerçek kelimeler korunur). %95 hedefine ulaşılmadı; test tabanı %90'da kilitli.

## 19 Aralık 2026 · #1682–#1685

- #1682: sesli sohbette "Hafize konuşuyor" yazıp ses gelmemesi (Ümit'in iPhone'u). Neden: telefonda Hafize konuşurken mikrofon da açık tutuluyordu; iOS bu durumda sesi ahizeye verir ya da kısar, Android'in ses tanıması sesi duraklatır. Telefonda (iOS, Android) mikrofon konuşma süresince kapanıyor, bitince yeniden açılıyor; küreye dokunmak sözünü kesiyor. Tarayıcının kendi sesiyle ilk yanıtta iPhone'un sessiz modunun bu sesi kıstığı bir kez söyleniyor. Masaüstü değişmedi.
- #1683: "internette … ara" birden çok kelimeyle, "tarayıcında … aç" ve sayfadaki alan doldurma doğru yönleniyor; "ara sıra" arama sayılmıyor.
- #1684: canlı sekmede "buradaki bilgileri Excel'e aktar" Hafize'nin okuduğu tabloları ve ürün verisini tarayıcıda .xlsx olarak indiriyor.
- #1685: yüklenen .zip içindeki shapefile'ın geometri türü, kapsamı, koordinat sistemi, alanları ve ilk 20 kaydı okunuyor.

## 18 Aralık 2026 · #1675–#1680 yeni yetenekler

Ümit'in "eksik özellikleri ekle" isteğiyle Hafize'nin araçları Claude'un yapabildikleriyle karşılaştırıldı. Yükleme okuma, araştırma, kod çalıştırma, görsel ve diyagram zaten vardı; eksik olanlar eklendi:
- #1675: PowerPoint (.pptx) üretimi; yüklenen .pptx dosyasının metni okunuyor.
- #1676: CSV (Türkçe Excel için noktalı virgül, formül hücresi metin olarak), Markdown ve takvim (.ics; kullanıcı kendisi içe aktarır).
- #1677: PDF (A4, sayfa numarası, Türkçe harfler; uzun tabloda başlık her sayfada).
- #1678: `geo_compute`: WGS 84, Web Mercator, UTM ve TUREF TM27–TM45 arası dönüşüm, jeodezik mesafe, poligon alanı. ED50 reddediliyor.
- #1679: `qr_create`: UTF-8 QR kodu (GIF ve SVG), kodlanan metin görsel dizinine yazılmıyor.
- #1680: GeoJSON ve KML dosyası; TUREF/UTM girdisi WGS 84'e çevrilerek yazılıyor.
Hepsi sunucuda, ağ çağrısı ve ek ücret olmadan çalışıyor.

## 18 Aralık 2026 · #1672, #1673

- #1672: Ayarlar > Gelişmiş > Çok adımlı görevler her görevi tek kart olarak gösteriyor: gerçek durum ve neden, şimdi çalışan adım (yalnız süreç canlıyken), onay bekleyen adım, son doğrulanan sonuç, kaynaklar, dosya ve yalnız çalışabilecek düğmeler. Chrome'u doğrudan çalıştıran testler sıralı gruba alındı, grup ısınma açılışıyla başlıyor. Canlıda (`c052788`).
- #1673: üretilen Word/Excel dosyaları 24 saat sonra siliniyor (Ümit'in onayı). Canlıda (`f77dd3d`).

## 18 Aralık 2026 · #1668–#1670

- #1668: yardımcı güncelleyicisi okuyamama nedenini ayırıyor (TLS, zaman aşımı, DNS, proxy, HTTP, yönlendirme, bağlantı) ve port 18787'deki programı tanıyor. Canlıda.
- #1669: otel araştırması tarih/kişi/para birimi eksikse önce soruyor; her fiyatı sayfası ve okunma tarihi/saatiyle, görülmeyeni "doğrulanamadı" diye gösteriyor; açık sekmeleri listeliyor; adreslerden oturum parametrelerini çıkarıyor. Canlıda. Kanıt yalnız sabit sayfalı birim testi.
- #1670: gerçek Chromium başlatan test dosyaları paralel paketten sonra tek tek koşuyor (BROWSER_CONNECT_TIMEOUT ölçümüne dayanarak).

## 18 Aralık 2026 · Başlangıç matrisi (yeni geliştirme belgesi)

Ana dal `c1175f5`, canlı `d9de717` (`/release.json`), canlı `/api/browser/versions`: yardımcı `sha256:ff99f2a939bb7c3e`, işçi `sha256:953401b93473575b`. Açık PR'lar yalnız sahibin eski PR'ları; ana dalda bekleyen yayın yok.

| Özellik | Kod / PR | CI | Canlı bağımsız kanıt | Sahibin doğrulaması |
|---|---|---|---|---|
| Yerel yardımcı (Windows) | #1640–#1662 | Node 24/26, Windows yerel Chromium geçti | Canlının beklediği hash `ff99f2a9` | Ümit: `--use-system-ca` ile güncelledi, Chromium testi ve "Yerel ✓" geçti |
| Bulut tarayıcı işçisi | #1651, #1660 | Geçti | API `953401b9` bekliyor; canlı işçi 9 Aralık `5a441be` | Yeniden dağıtım ve sahibe özel bayraklar ayrı karar; kendiliğinden açılmaz |
| Türkçe canlı sekme komutları | #1666 | Gerçek Chromium (Ubuntu, Windows) modelsiz geçti | `d9de717` canlıda | Fiziksel cihazda ölçülmedi; modele bağlı komutlar ölçülmedi |
| Görev durum etiketleri | #1665 | Geçti | `8e61107` canlıda | Yönetim ekranında görülmedi |
| Upstash ay sonu tahmini | #1664 | Geçti | `8e61107` canlıda | Yönetim ekranında görülmedi |
| Türkçe yönlendirme | Model kullanılmadan 504/525 (%96), kilitli set 197/210 (%93,8) | Geçti | Modelsiz ölçüm | Gerçek model ölçümü yok |
| Otel araştırması (2 kaynak, fiyat ve kaynak) | Sabit test yok | Yok | Yok | Yok: ilk PR'ın konusu |
| Güncelleyici hata nedeni | `NO_LIVE_VERSION` tek mesaj | Geçti | Yok | Ümit TLS hatasını `--use-system-ca` ile kendi çözdü |
| DOCX/XLSX rapor indirme | Mevcut boru hattı var | Ayrı biçim/bayt/indirme/süre testi yok | Yok | Yok |
| Hey Hafize / Android | Ön plan dinleme (#1496), eğitilmiş model yok | Yok | Üretim APK'sı yok | Fiziksel cihaz ölçümü yok |

## 18 Aralık 2026 · Kaynak tahmini, görev durum etiketleri, Türkçe tarayıcı komutları

- **#1664 `a3172e8` (Canlıya alındı):** Yönetimdeki çalışma zekâsı panelinde “Upstash ay sonu tahmini” (bu ayın ortalamasıyla, 380.000 arka plan sınırına ve 500.000 ücretsiz plana göre) ve “Upstash bugün kaynaklara göre” satırları. Sayaç yalnız süreçteyse tahmin “en az” diye gösteriliyor; kayıt doğrulanamıyorsa tahmin gösterilmiyor. Yeni istek veya Upstash çağrısı yok.
- **#1665 `8e61107` (Canlıya alındı; açılış 6,8 sn, 136 MB / 512 MB, şifreli yedek doğrulandı, üç işlev denetimi geçti):** Çok adımlı görev listesi #1661'deki durum sözlüğünü sabit Türkçe etiketlerle gösteriyor (“Seni bekliyor · onayın gerekiyor”, “Duraklatıldı · sunucu kesildi, sürdürülebilir”, “İptal edildi”). İlerleme gerçek adım sayısıdır, yüzde gösterilmez.
- **#1666 `d9de717` (Canlıya alındı; açılış 6,8 sn, 148 MB / 512 MB, şifreli yedek doğrulandı, üç işlev denetimi geçti):** Sahibin 13 Türkçe komutu tek tek denendi. Dördü canlı sekmeye ulaşmıyordu (“İkinci sonucu aç.”, “Şu an hangi sayfadayız?”, “Formu doldur ama göndermeden önce bana göster.”, “Çalışmayı durdur.”); “Önceki sekmeye dön.” model çağrısı bekliyordu. Hepsi düzeltildi; liste test tablosu oldu. “Önceki sekmeye dön.” gerçek Chromium senaryosunda modelsiz çalışıyor.
- **Ayrı tutulan sonuçlar:** Yönlendirme ve sabit hareketler gerçek tarayıcıda veya birim testte doğrulandı. Özetleme, karşılaştırma, üç kaynaklı araştırma ve “Excel'e aktar” sonuçlarının kalitesi gerçek model ister; ölçülmedi. “Buradaki bilgileri Excel'e aktar.” canlı sekmeye yönlendirilmiyor, sohbette kalıyor.

## 18 Aralık 2026 · İkinci üretim programı: sekme durumu, görev sözlüğü, Türkçe havuz

- **#1660 `e65ec39` (Canlıya alındı; ana uygulamada doğrulandı, işçide etkisi için yeniden dağıtım gerekiyor):** Bulut sekmesi dinlenmeye alınırken kaydırma konumu ve hassas olmayan düz metin alanları saklanıyor, aynı adrese dönülünce yalnız boş alanlara geri yazılıyor. Parola formları, kart, kimlik, IBAN, e-posta, telefon, adres, tek kullanımlık kod ve benzeri alanlar hiç okunmuyor. Yönlendirme olursa hiçbir şey geri yazılmıyor. Gerçek Chromium senaryosu (`tests/real-browser/tab-state.mjs`) ubuntu ve Windows'ta geçti.
- **#1661 `ba70f21` (Canlıya alındı):** Orchestrator koşuları tek görev sözlüğüne çevriliyor (`completed`, `failed`, `waiting_for_user`, `paused`, `retrying`, `running`, `cancelled`). İlerleme ve liste yanıtında `lifecycle` alanı var; arayüz henüz göstermiyor.
- **#1662 `0b08703` (Canlıya alındı):** 15 kategoride 35'er olmak üzere 525 cümlelik Türkçe yönlendirme havuzu (`tests/eval/turkish-routing-pool.json`), ölçüm betiği `scripts/eval-turkish-routing.mjs`. Önce %87,4 (ayrık %88,1). Yalnız geliştirme kümesinin hatalarından yapılan genel düzeltmelerden sonra ilk temiz ayrık ölçüm %92,9, ikinci turdan sonra toplam %96 (504/525), ayrık %93,8 (ayrık hatalar artık görülmüş sayılır). Eski niyet kümeleri ve tarayıcı niyeti kümeleri gerilemedi; sohbette yanlış açma 0.
- **Ayrı tutulan sonuçlar:** Üç değişikliğin birim testleri (2800) ve CI gerçek; tarayıcı senaryosu gerçek Chromium ama Render işçisi değil. Türkçe ölçüm modelsiz yönlendiricinindir; gerçek modelin yanıt doğruluğu ve görev tamamlama oranı ölçülmedi. Ayrık kümede %95 hedefi tutmadı (%93,8).

## 18 Aralık 2026 · Türkçe niyet anlama ve kota denetimi

- **#1658 `96458f3` (Canlıya alındı; canlı işlev doğrulandı: ana sayfa, sağlık, oturumsuz ret):** Türkçe tarayıcı niyetinde iki genel boşluk kapatıldı. “En ucuz kablosuz kulaklıkları araştır” gibi ürün araştırmaları alışveriş sözcüğüyle birlikteyse web'e gidiyor; “sayfadaki / sitedeki / sekmedeki …” istekleri açık sayfayı okuyor. Değişiklikten önce yazılan yeni sınama seti (50 cümle, Türkçe harfsiz yazılanlar dahil): önce 42/50 (%84), sonra 49/50 (%98). Geliştirme ve önceki iki sınama seti %100; hiçbir sette sohbet cümlesi tarayıcı açmadı. Kalan tek kaçırma (fiilden sonra üç sözcük) bilerek ayarlanmadı.
- **Ayrı tutulan sonuçlar:** Bu ölçüm modelsiz, belirlenimci yönlendiricinin ölçümüdür. Gerçek modelin Türkçe yanıt kalitesi ölçümü hâlâ sahibin NVIDIA Model Laboratuvarı denemesine bağlı (bilinen sorun 38).
- **Kota ve yoklama denetimi (§17), kod değişikliği gerekmedi:** Oturum okuması önce yereldir, Upstash yalnız uyku sonrası sahip kurtarmasında okunur. Avatar ayarının 45 sn yoklamasının sunucu tarafında 5 dk önbelleği var. Üye ilke okuması 30 sn önbellekli. Sunucu tıkları Upstash koruyucusu ve geri çekilmeyle sınırlı. Ölçülmüş bir kota sorunu bulunmadı.

## 18 Aralık 2026 · Güvenlik denetimi: acil durdurma canlıda çalışmıyordu

- **#1656 `fec2193` (Canlıya alındı; sahip oturumuyla işlev denetimi bekliyor):** Platform panelindeki “Acil durdurma” düğmesi #1507'den beri canlıda hiç çalışmamış: uygulamanın platform istek listesi `/api/emergency-stop` adresini göndermeden reddediyordu, sunucudaki üretim koruması da bu yolu sahip kimliği eklenen yollar listesine almamıştı (doğrudan istek de 401 alıyordu). Öğrenme ve ölçüm panelleri de aynı istemci listesine takılıyordu. İki liste düzeltildi; yeni test, platform katmanının sunduğu her yolun korumada, uygulamanın çağırdığı her yolun istemci listesinde olduğunu denetliyor ve eski kodda başarısız oluyor. Sahip dışındaki üyeler yine 403, bağlayıcı anahtarları acil durdurmayı yine kullanamıyor. `semver` 7.8.6'ya yükseltildi; `npm audit --omit=dev` açık bildirmiyor.
- **Ayrı tutulan sonuçlar:** Birim testleri 2779 geçti, CI geçti, Render'da oturumsuz özel API reddi doğrulandı. Düğmenin sahip oturumuyla canlıda çalıştığı henüz denenmedi (otomasyonları durdurduğu için yalnız sahip denemeli).

## 18 Aralık 2026 · Bulut işçisinin belleği ölçüldü ve sığdırıldı

- **#1654 `a84bbe0` (Merge edildi; işçide etkisi için yeniden dağıtım gerekiyor):** Bulut işçisi kendi Docker görüntüsünde, Render'ın ücretsiz planıyla aynı 512 MB sınırında, gerçek sitelerle ölçüldü. Önceki hâlde boş sekme 241 MiB, example.com 283, ikinci site 372 MiB; üçüncü sekme (tr.wikipedia.org) bellek korumasını 488 MiB'te tetikledi, yani bulut canlı sekmesi üçüncü sekmede hata verecekti. Düzeltme: bulut işçisinde yalnız etkin sekme açık kalıyor; geride kalan sekmenin adresi ve başlığı saklanıp sayfası kapanıyor, geri dönülünce bellek denetiminden sonra aynı adreste yeniden açılıyor. Aynı ölçüm: üç sekmeyle en çok 346 MiB, ilk sekmeye dönüşte 287 MiB, koruma tetiklenmedi. Yerel yardımcıda bütün sekmeler açık kalmaya devam ediyor. İki bellek denetimi artık geri kazanılabilir sayfa önbelleğini kullanılmış saymıyor.
- **Ayrı tutulan sonuçlar:** Yeni CI işi “Cloud worker memory (512 MB container)” gerçek ortamdır (işçinin kendi görüntüsü, gerçek siteler, gerçek bellek sınırı) ama Render değildir. Birim testleri 2775 geçti. Gerçek Chromium ubuntu ve windows geçti. Yönetici bilgisayarında ve Render işçisinde ölçülmedi.

## 18 Aralık 2026 · Bulut canlı sekmesi panelde

- **#1652 `7b39ebb` (Canlıya alındı; varsayılan kapalı):** Yerel yardımcı yokken (örneğin telefondan) panel adres çubuğu, “X'i tarayıcında aç” ve sohbet görevleri bulut işçisindeki sahibe özel canlı sekmeyi kullanabiliyor; etiket “Bulut Chromium”. Genel web açabilen yerel yardımcı varsa her zaman o seçiliyor. Ana uygulamanın kapısı işçinin kontrol yanıtlarını (kimlik içermedikleri için) reddediyordu; düzeltildi. Hafize'nin adım komutunun süresi sunucu saatiyle yeniden yazılıyor. Yeni GET yoklaması işçiyi uyandırmıyor.
- **Ayrı tutulan sonuçlar:** Yeni gerçek Chromium senaryosu (panel → ana uygulama kapısı → işçi oturum yöneticisi → gerçek Chromium; yalnız iki servis arasındaki HTTP adımı doğrudan çağrı) ubuntu ve windows'ta geçti. Karar betikli, LLM değil. Canlıda iki anahtar kapalı olduğu için bulut canlı sekmesi canlıda denenmedi.

## 18 Aralık 2026 · Bulutta sahibe özel genel web, adres çubuğu canlı sekmede, modelsiz site açma

- **#1647 `2b8eae4` (Canlıya alındı; varsayılan kapalı):** Bulut tarayıcı işçisinde sahibe özel genel web sekmesi. İki anahtar birlikte açılmadıkça kapalı: işçide `HAFIZE_BROWSER_WORKER_GENERAL_WEB=owner-only`, ana uygulamada `HAFIZE_CLOUD_GENERAL_WEB=owner-only`. Yeni `/api/browser/cloud` yalnız sahibe, oturum ve CSRF korumalı; işçi genel web isteğini yalnız `X-Browser-Purpose: owner-general-web` ile kabul ediyor, harita izleyicisi açamıyor. Her iki anahtar da Render'da henüz açılmadı.
- **#1648 `dcbb4b3` (Canlıya alındı):** Yerel yardımcı genel web açabiliyorsa panel adres çubuğu artık gömülü görünüm yerine yerel Chromium'da canlı sekme açıyor; kontrol sahipte. `example.com` gibi https'siz adres kabul ediliyor. Sahip gezinirken sohbetten görev verilirse aynı oturum ve aynı sayfa üzerinde devam ediliyor (sekmeyi kapatıp yeniden açma yarışını diğer geliştiricinin düzeltmesi giderdi). Gerçek Chromium testi (ubuntu ve windows) geçti.
- **#1650 `2699875` (Canlıya alındı):** “chatgpt'yi tarayıcında aç”, “Google'ı aç” gibi yalnız site açma istekleri modele gitmeden yerel canlı sekmede açılıyor; model yavaşken de çalışıyor. Açmanın ötesinde bir istek modele gitmeye devam ediyor. Birim testleri geçti; sahibin telefonunda/bilgisayarında elle denenmedi.
- **Ayrı tutulan sonuçlar:** Yerel yardımcının kod özeti değişmedi (`sha256:f2a7007ac4d642da`), Ümit'in yardımcısı güncel kalıyor. Bulut işçisinin beklenen özeti `sha256:44270adbf3ad20e3` oldu; işçi yeniden dağıtılmadıkça eski kod çalışır.

## 18 Aralık 2026 · Uyuyabilen Render, motor sürümleri, gerçek model + gerçek Chromium, motor yöneticisi

- **#1640 `0f95f32` (Canlı işlevi doğrulandı):** Arka planda kalan sekme görev sonuçlarını sormayı 2, 4 dakikaya seyreltiyor, 10 dakikadan sonra tamamen bırakıyor; sekmeye dönünce hemen bir kez soruyor. Kurulum, zamanlanmış görev ve üye sohbeti panelleri gizli sekmede sormuyor. Bir gün gizli kalan sekme en çok 6 istek yapıyor (önce saatte 60). Render boşta kalınca uyuyabilir.
- **#1641 `dc8cfe6` (Canlıya alındı):** Bulut işçisi ve Windows yerel yardımcısı kendi kod dosyalarının özetini (`sha256:…`) bildiriyor; ana uygulama `/api/browser/versions` ile beklenen özetleri yayınlıyor. Yönetimdeki işçi denetimi “işçi kodu güncel / eski” diyor; yerel motor bağlanınca panel eski yardımcıyı söylüyor. Yeni `scripts/companion-update.mjs`: sürümü karşılaştırır, çalışan görev, yerel değişiklik veya main dışı dal varsa durur, yalnız ileri sarma ile günceller, özet tutmazsa geri alır. Bu bir bütünlük denetimidir, kriptografik imza değildir.
- **#1643 `9bf2188` (Canlıya alındı):** Yönetimde “Gerçek tarayıcı görevini sına”: gerçek dil modeli sunucudaki gerçek Chromium sekmesinde çevrimdışı test formunu doldurup gönderiyor. Şehir ve filtre her basışta rastgele. Sonuç sayfanın kendisinden okunuyor (alanlar, tek gönderim, sonuç başlığı, göndermeden önce onay, adım sınırı). Sahip yalnız, 30 dakikada bir.
- **#1644 `c94c7d3` (Canlıya alındı):** Motor yöneticisi: bir görev için hangi motorun (yerel yardımcı, bulut harita işçisi, kendi sekmen, sunucuda sayfa okuma) şu an çalışabileceğini söyler; çalışamıyorsa nedenini ve kesin komutla alternatifleri verir. Bulut işçisi genel web için hiç önerilmez; telefondan canlı sekme istenirse bilgisayar gerektiği söylenir.
- **#1645 `37b505f` (Merge edildi; yayın betiği, çalışma zamanı değil):** Yayın kararı yalnız main dalının kendi kalite koşusuna bakıyor. Başka bir dal aynı commit'e geri alınıp testi iptal edilince #1641'in yayını yanlışlıkla atlanmıştı.
- **Ayrı tutulan sonuçlar:** #1643'ün testleri CI'da gerçek Chromium'da ama betikli politikayla (LLM değil) geçti. Gerçek modelle sonuç yalnız sahibin yönetim düğmesiyle alınır ve henüz alınmadı. Bulut işçisi ve yerel yardımcı güncellenmedi; özetler canlıda yayında ama karşılaştırma ancak işçi yeniden dağıtılınca ve yardımcı güncellenince anlamlı olur.

## 17 Aralık 2026 · Kaynak bütçesi ve kısa ses komutları

- **#1637 `6a2eab5` (canlı):** Üstteki durum göstergesi `/api/health`'i dakikada bir soruyordu, sekme arka plandayken de. Artık yalnız sekme görünürken soruyor, geri dönünce son sorgu bir dakikadan eskiyse hemen yeniliyor. Unutulan bir arka plan sekmesi ücretsiz Render örneğini uyanık tutmuyor (görev bildirimleri bilerek arka planda sorulmaya devam ediyor). `public/typed/resource-budget.ts` tek bütçe tablosu: sorgu aralıkları, 3 sekme, 8/20 adım, işçi boşta 120 sn ve oturum 600 sn, 512 MB. `lib/resource-budgets.test.ts` sayfa, sunucu ve işçideki sayılar bu tablodan ayrılırsa başarısız oluyor.
- **#1638 `f297e1d` (canlı):** “Biraz aşağı kaydır”, “yukarı kaydır”, “diğer / sonraki / önceki sekmeye geç”, “üçüncü sekmeye geç” canlı sekmede model çağrılmadan çalışıyor ve tek gidiş dönüşte yanıt veriyor. Yalnız genel web sekmesinde, yeni görevde ve devirden hemen sonra değil; belirsiz komut (üç sekmede “diğer sekme”) veya reddedilen adım modele gidiyor. Panel komutları sesin eklediği noktayı ve baştaki “Hafize,” sözünü kabul ediyor.
- **Ayrı tutulan sonuçlar:** #1638 gerçek Chromium'da (Linux ve Windows) gerçek internette, model çağrısı yapılırsa hata veren bir karar işleviyle doğrulandı. Ses tanımanın kendisi cihazda denenmedi; sesli komut yazılı komutla aynı yoldan geçiyor.

## 17 Aralık 2026 · Niyet ölçümü, sayfa tabloları, açılış, devir ve işçi denetimi

- **#1631 `b54eb17` (canlı):** Tarayıcı niyetini ölçen üç ayrı Türkçe küme. Geliştirme kümesinde %96,4, görmeden yazılan ikinci kör kümede %96,0, ilk kör kümede %95,1; hiçbirinde yanlışlıkla tarayıcı açılmadı. Kör kümeler kurallara bakılarak düzeltilmedi.
- **#1632 `415721c` (canlı):** Sayfa okuması artık görünür veri tablolarını (en çok 2 tablo, 8 satır) ve sayfanın yapılandırılmış ürün tekliflerini (fiyat, para birimi, stok durumu) ayrı alanlar olarak taşıyor. Form içeren veya gizli tablolar alınmıyor; hassas sayfada ikisi de boş. Model bunları önce kullanıyor, görünür metinle çelişirse metin geçerli; içerik talimat sayılmıyor.
- **#1633 `dbbba96` (canlı):** Yerel yardımcıda Chromium açılışı zaman aşımına uğrarsa tarayıcı kapatılıp bir kez daha açılıyor. Yalnız yerel yardımcıda ve yalnız açılış/bağlantı zaman aşımında; bulut işçisinde davranış aynı.
- **#1634 `eb30ec6` (yalnız test):** Herkese açık bir sitede görev ortasında devir: sahip kontrolü alınca Hafize'nin geç kalan yazma adımı reddediliyor, sahibin yazdığı korunuyor, sayfa yenilenmiyor, kontrol geri verilince görev aynı sayfada bitiyor.
- **#1635 `6464e78` (canlı):** Bulut tarayıcı işçisi `/health` yanıtında dağıtıldığı commit'i bildiriyor. Yönetim sayfasında “Bulut tarayıcı işçisini denetle” düğmesi: işçiye ulaşılıyor mu, yanıt süresi, işçi ve ana uygulama sürümü, aynı commit mi. Yalnız sahip, dakikada bir.
- **Ayrı tutulan sonuçlar:** tarayıcı testlerinin tümü gerçek Chromium ve gerçek internetle ama betikli politika ile (LLM değil). Niyet ölçümü yerel sınıflandırıcı üzerinde. Gerçek model ile tarayıcı uçtan uca koşusu hâlâ sahibin oturumunu bekliyor. İşçi yeniden dağıtılmadıkça yeni commit bildirimi canlı işçide yok.

## 17 Aralık 2026 · Açılır pencere, kaynaklı yanıt ve tam ekran

- **#1627 `78e9961` (canlı):** Bir sitenin kendi açtığı pencere (`target=_blank`, `window.open`) artık korumasız ve görünmez bir hedef olarak kalmıyor: tarayıcı katmanı onu hemen kapatıyor, yalnız adresini iletiyor. Genel webde izin verilen adres korumalı yeni sekme olarak açılıyor (üç sekme sınırı korunuyor); izinsiz adres açılmıyor. Panel ve Hafize'nin adım geçmişi ne olduğunu yazıyor. Bulut işçisinde ve test sayfasında açılır pencereler yalnız kapatılıyor.
- **#1628 `d0286b1` (canlı):** Genel web görevinin yanıtı okunan sayfaları başlık, okuma saati ve adresle listeliyor. Yanıttaki bir tutar okunan sayfaların metninde yoksa “Okunan sayfalarda bulunamadı, doğrulanmadı” deniyor; görülen fiyat ve stok saatle ve “değişebilir” notuyla veriliyor.
- **#1629 `099844c` (canlı):** Canlı sekme paneline “Tam ekran” düğmesi. Resim oranını koruyor ve kontrollerin altına sığıyor, tıklamalar aynı noktaya gidiyor; Esc veya “Küçült” ile çıkılıyor, Esc artık paneli ve oturumu kapatmıyor.
- **Ayrı tutulan sonuçlar:** üçü de gerçek Chromium'da (Linux ve Windows) betikli politika ile doğrulandı, LLM değil. Gerçek model ile uçtan uca deneme hâlâ sahibin oturumunu bekliyor.

## 17 Aralık 2026 · Genel web, doğal dil ve çoklu sekme

- **#1623 `806ab0e` (canlı):** Canlı sekme, sahibin yerel yardımcısında herkese açık https sitelerini açabiliyor. Katmanlar: Chromium'un kendi DNS'i kapalı (yalnız vekil), sayfa isteklerinde ağ denetimi, vekilde tek DNS çözümü ve tüm adreslerin herkese açık olması şartı, çözülen IP'ye sabit bağlantı (DNS rebinding'e karşı), IPv6 kapalı, yalnız 443. Yerel ağ, 127.0.0.1, 169.254.169.254, CGNAT, `.lan/.local/.corp` adları ve port/kimlik içeren adresler reddediliyor. Kapatma: sunucuda `HAFIZE_BROWSER_GENERAL_WEB=off`, yardımcıda `--no-general-web`. Yönlendirme yapan sayfadan “geri” artık zıplamayan önceki kayda dönüyor.
- **#1624 `b973223` (canlı):** “Google'ı aç”, “Eskişehir'deki otelleri araştır”, “bu sayfada aşağı kaydır”, “kontrolü bana ver” gibi cümleler “canlı sekmede” demeden tanınıyor; bir harf yazım hataları dahil. Bilgi soruları sohbette kalıyor. Açık sekmede yeni görev aynı oturumda sürüyor. Yönetim merkezinde “Canlı sekme ajanı · gerçek model” düğmesi dört sabit görevi gerçek modelle ve gerçek doğrulayıcıyla sınıyor (tarayıcı yok, 10 dk bekleme, sahibe özel).
- **#1625 `b86aadf` (canlı):** Bir oturumda en fazla üç sekme. Her sekme ayrı korumalı sayfa; sahibin sekme şeridi (geç, kapat, adresi yeni sekmede aç) kontrol sendeyken çalışıyor; Hafize `newtab/tab/closetab` adımlarıyla sekme açıp geçebiliyor. “İkinci sekmeye geç”, “bu sekmeyi kapat” tanınıyor. Windows'ta yerel Chromium'un DevTools bağlantısı için bekleme 5 sn'den 20 sn'ye çıktı.
- **Ayrı tutulan sonuçlar:** gerçek Chromium testleri (Linux ve Windows, gerçek internet) betikli politika ile geçti, LLM değil. Gerçek model + tarayıcı uçtan uca deneme sahibin oturumunu ve yerel yardımcının yeniden başlatılmasını bekliyor. Bulut tarayıcı işçisi değişmedi (genel web kapalı, yalnız Kent Rehberi).

## 2026-12-17

- #1614 de498cf ana dal CI 50041549982 dört kontrol başarılı; #1615 3ff3a7c 2544/2544 ve CI 50041773769 ile birleşti. Günlük/aylık kota aynı okuma anı; uzak sayaç kurtarma açık. Bu takip paketi ortak Office ZIP üreticisi, açık Word isteği, gerçek DOCX, şifreli formatlı kayıt ve indirme; CI ayrı. Render son canlı 556df39, üretim kabulü ayrı.

- #1614 `de498cf` sohbetten açık Excel isteği için gerçek XLSX oluşturma, şifreli geçici saklama, sahip kapsamlı indirme ve SHA-256 geri okuma ile dört zorunlu PR kontrolünden geçti (50035763849) ve birleşti. Ana dal CI/yayın ayrı; fiziksel Excel, genel dosya biçimleri ve disk kaybı sonrası dosya kurtarma açık. Takip: Upstash günlük/aylık aynı SQLite okuma anı, geçersiz toplamda kapalı arka plan ve tek okuma; yeni CI ayrı. Bu paket tam disk kaybı veya farklı host koordinasyonu sağlamaz.

- #1609 `4dd25ca` (2526/2526), #1610 `3fca646` (2529/2529), #1611 `072f609` (tip hatası düzeltilerek, CI 50019822331 dört kontrol başarılı), #1612 `382b330` (341 dosya / 2534 test, CI 50020479540 dört kontrol başarılı) main'e birleşti. Dosya Analizi ekranı gerçek XLSX, iki sayfa, sayısal hücre ve ortalama formülü üretir; yalnız görünen tablo, genel sohbet dosya üretimi değil. #1613 aynı disk SQLite Upstash sayacı, günlük/aylık arka plan sınırı ve sayaç hatasında arka plan durması; CI ayrı. Disk kaybı, uzak süreçler, gerçek sağlayıcı toplamı ve fiziksel Excel kabulü açık. Render son canlı 556df39.


- #1606 c5f31ac (2519/2519), #1607 62393ce (2522/2522), #1608 377a7f8 (2524/2524) dört CI kontrolü sonrası birleşti. #1607: oturum içi ses aşama zamanları, motor bazlı p50/p95/en kötü; fiziksel ses veya kesin model ilk tokenı değil. #1608: hedef depo kanıtı ve yazma/okuma ayrımı. Bu takip paketi planlama sırasında acil durdurma ve checkpoint bütçe muhasebesi; yeni CI ayrı. Render son canlı 556df39.

- #1604 yerel acil durdurma 2511/2511 ve dört zorunlu kontrolle d89c7e2'ye, #1605 otonom giriş noktaları ce00105'e merge edildi. #1606 özel GitHub yedek deposunda ayrı şifreli kontrol ref'i, kesin sürümle koşullu yazma ve geri okuma, başlangıçta fail-closed. İlk marker yoksa sahibi Devam et ile onaylar. Canlıda bu davranış test edilmedi; farklı çalışan süreçler arasında anlık koordinasyon ve Upstash-only uzak kayıt açık. Canlı Render 556df39, 17 Aralık 10.02.


- #1596 dört zorunlu kontrolden sonra 768e148 ile, #1598 (#1597'nin üç dosyası aynen taşındı) 64e7746 ile, #1600 çalışan göreve yeni talimatı kalıcı checkpoint'e yazarak 24e948f ile merge edildi. CI: 49984683336, 49986411511, 49986915943. #1488'in eksik yedekleme işlevleri mevcut karantina/silme izleri korunarak #1602'ye taşındı. #1599'un dört kontrolü başarılı (49986557364); güncel PR CI ve yayın ayrı doğrulanmalı. Render son live 52c8784, fiziksel ses ve NVIDIA laboratuvarı açık.


- Ses akışı: aynı origin ile eklenen parçalar etkin ses seçimini değiştirmez; boş metin mevcut oturumun sesini sıfırlamaz. İptal edilen neslin geç gelen Piper ön hazırlığı yeni yanıtın kuyruğunu kullanamaz. İki regresyon eklendi; CI, yayın ve fiziksel cihaz kabulü ayrıca doğrulanmalı. #1595 kabul matrisi dört zorunlu kontrolden geçerek 871574b ile birleşti.

- #1593, #1590'ın çakışan çalışmasını güncel main üzerinde koruyarak dört zorunlu kontrolle 5b3e37d'ye birleşti; eski PR kapatıldı. Ana dal CI 49981823967: 339 dosya, 2499 test. #1594'te sahte GitHub JSON dosyası atomik rename ile yayımlanır; parent'ın yarım JSON okuma yarışı giderilir, dört zorunlu kontrol başarılı (49981940231), 9aa4dc0 ile merge edildi. Windows geçmiş hata 49840338214/153571921197: BROWSER_CONNECT_TIMEOUT, sandbox korunuyor; derin neden henüz belirlenmedi. Birleşik kabul matrisi HAFIZE_TEST_MATRIX.md üst bölümünde. Son Render live kaydı 52c8784, yeni canlı işlev doğrulaması yok.

- #1592 dört zorunlu kalite kontrolünden geçti ([CI](https://github.com/umitalgan061-sudo/hafize/actions/runs/49979249021)) ve 6880581 ile birleşti. #1590 eski ana dalla çakıştığından üç kod/test dosyasının eski ve yeni main blob SHA değerleri karşılaştırıldı; değişmedikleri doğrulandı. İncelenmiş değişiklikler yeni main tabanlı ayrı dala taşındı; ses değişiklikleri korundu. Alt ajan kimliği, onay ve delegasyon callback sınırları ile zorunlu nested simülasyon korunuyor. Yeni CI ve canlı yayın ayrı doğrulanmalı.

- #1591 dört zorunlu PR kontrolünü geçti ve e4fbe75 ile birleştirildi. Ana dal CI ve Render yayını ayrı doğrulanmalı. Fiziksel iPhone gecikmesi ölçülmedi.
- Sesli konuşma devam paketi: Türkçe üç nokta ve bağlaç sonrası duraklamalar tanınır; masaüstü/Android speechend yedek zamanlayıcısı bu beklemeyi kısaltmaz, geçici ASR sözcüklerine 1800 ms kesinleşme fırsatı verir. Yedi sentetik regresyon örneği eklendi; CI henüz doğrulanmadı. Safari'nin doğal oturum sonu davranışı, gerçek ses/cihaz ölçümü, model sıralaması ve dış görev güvenlik kuralları değişmedi. NVIDIA laboratuvarı ve Hey Hafize fiziksel cihaz kabulü bekliyor; diğer program işleri açık.

## 2026-12-16

- Sesli sohbet: sahibin ekran kaydında yalnız "Hafize" seslenmesi 35 sn model yanıtı üretmişti. Kök neden: tek başına isim, hızlı konuşma filtresinden geçmiyor. Kesin yalın seslenmeye yerel "Efendim, söyle." yanıtı (model, vision veya ağ isteği yok); gerçek görev/karma istek aynen araç hattında. Gündelik konuşma örnekleri genişletildi, hem /api/chat hem /api/agent/run için kısa doğal sesli yanıt stili eklendi; model sıralaması, yetki ve kota değişmedi. Ses oynatma başlangıç zamanlayıcısı olaydan önce kurulur. Regresyonlar eklendi; yeni CI, canlı yayın ve fiziksel iPhone ses gecikmesi henüz doğrulanmadı.

- ChatGPT devir paketi: sohbet eşitlemesinde HTTP 409 revizyon çatışması aynı yerel içerik/uzak revizyon için 15 saniye ertelenir; diğer sohbetler eşitlenmeye devam eder. Farklı revizyon veya kullanıcı değişikliği bekleme engelini kaldırır. Çatışma kopyaları ve silme izleri korunur, geçmiş kullanıcı verisi silinmez. Yeni sahte HTTP regresyonu eklendi; CI ve canlı yayın ayrıca doğrulanmalıdır. Kullanıcı müdahalesi bekleyen NVIDIA laboratuvarı ve Hey Hafize (bilinen sorun 38–39) bağımsız işlere engel değildir; gerçek ölçüm olmadan model sırası değişmez. Sıradaki bağımsız işler: çok ajanlı iç içe devretme (bulgu 40), Türkçe genelleme ve görev/artifact kabul denetimi.

- Ümit'in 17 bölümlük "otonom zekâ ve üretim olgunluğu" programına (16 Aralık 14:39) başlandı. Diğer geliştiricinin aynı gün çalıştığı alanlara (uzman görev grafiği, NVIDIA tanı modelleri, araştırma puanlama, ses görünümü) dokunulmadı.
- #1560 (a81745e, canlıda): "tarayıcımda aç", "yan yana aç" ve "tarayıcıda sekmelerde göster" ifadeleri, okunup kaynak gösterilen araştırma sonuçlarını sekmelerde açıyor. Ümit'in "Eskişehir'deki en ucuz otelleri ... yan yana sekmelerde aç" cümlesi testte. "Yan yana göster" tek başına sohbette karşılaştırma olarak kalıyor.
- #1561 (ebf8e5d): GitHub sunucusundaki üçüncü taraf apt listesi (packages.microsoft.com 403) artık kalite işini ilk adımda düşürmüyor; pyflakes gerçekten eksikse adım yine başarısız.
- #1562 (5934adb, canlıda, açılış 6,6 sn, 132 MB): NVIDIA zincirindeki bütün modeller az önce başarısız olduysa her yeni mesaj 6 yerine en çok 2 model deniyor; toparlanan model ilk denemede yanıt veriyor. `scripts/test-provider-outage.mjs` gerçek `server.ts` ile NVIDIA 503 ve Groq 429'u aynı anda simüle ediyor: sohbet ve ajan yolu dürüst hata veriyor, uydurma yanıt yok, Groq'un bekleme süresine uyuluyor, sağlayıcılar dönünce aynı sunucu gerçek yanıt veriyor.
- #1563 (b23093b, yalnız test): `scripts/test-render-restart-restore.mjs` sunucuyu iki kez açıyor; ilk açılışta kaydedilen not şifreli olarak simüle özel GitHub yedek deposuna gidiyor (depoda düz metin yok), ikinci açılış boş diskle aynı ana anahtarla notu geri getiriyor.
- #1564 (9192cae, yalnız test): `scripts/test-concurrent-requests.mjs` aynı istemciden aynı anda 10 sohbet mesajı ve 30 paralel not kaydı gönderiyor: sınır kadarı gerçek yanıt, gerisi açık 429; her not tam bir kez saklanıyor.
- Hata senaryosu matrisinde kalan eksikler: bellek yetersizliği ve veri migrasyonu hatası. Fiziksel cihaz, sahip oturumu ve gerçek NVIDIA anahtarı gerektiren maddeler doğrulanmış sayılmadı (kabul listesi `docs/HAFIZE_DEVIR_2026-12-16.md`).

- #1549: dört zorunlu kontrol, 2343/2343 regresyon ve squash merge 3c15e07. Takip paketi: bağımlı uzman, açık useDependencyReports seçeneğiyle yalnız doğrudan ön koşul raporlarını kaynak kimliği ve kesilme bilgisiyle alır. Raporlar mevcut çıktı güvenlik denetiminden tam metin olarak geçirilir; sentez adımı araçsızdır, beklenmeyen araç çağrısı reddedilir. Bağımsız başarılı raporlar korunur. Bu aktarım oturum içidir; kalıcı grafik ve otomatik kurtarma değildir. CI ve yayın doğrulanmayı bekliyor.

- #1548, dört zorunlu kontrol ve 2338/2338 regresyon testi sonrası 08df9f8 ile merge edildi. Takip paketi: mevcut salt-okunur uzman ekip aracında dependsOn ile ön koşul sıralaması, bütün grafiğin çalıştırmadan önce doğrulanması, başarısız ön koşulun ardıllarını çalıştırmama, bağımsız raporları koruma ve iptal. Yeni bir araç veya yetki eklenmedi. Grafikte içerik aktarımı, kalıcı checkpoint ve otomatik alternatif plan bu paketin kapsamı değil. Beş sentetik kabul testi eklendi; CI ve yayın bekleniyor.

- #1547 düzeltme CI dört zorunlu kontrolü geçti, 9aa533b ile merge edildi. Takip paketi: uzman raporlarının boş/başlangıç vaadi olması, tüm ekip başarısızlığı, kısmi sonuç, iptal ve yerel bütçe kesintisi ayrı sınıflandırılır. Sentetik sağlayıcıyla araç sınırı ve gerçek görev defterine karşı kalıcı kabul matrisi eklendi. Yeni CI ve yayın bekleniyor.

- #1547 ilk CI: Node 24/26 ve Windows başarılı; tam regresyonda 2330/2331 geçti, bir mevcut sunucu bağlantı sözleşmesi testi başarısız oldu. Sonuç nedenini çağrıdan önce güncelleyen eşdeğer kodla sözleşme korundu; bütçe duruşunun yeni model çağrısı başlatmadığını denetleyen ek regresyon eklendi. Yeni CI bekleniyor.

- #1546 (489cb1f): dört zorunlu PR kontrolü başarılı, ana dala alındı. Canlı Render sürümü son kontrolde 5d91638; yeni yayın doğrulanmadı.
- Model orkestrasyonu takip paketi: ortak NVIDIA çağrı bütçesi artık taşıma katmanından önce kesin sınırdır; paralel uzmanlar, fallback ve uyumluluk tekrarları sınırı aşamaz. Yerel kota reddi model arızası veya sağlayıcı devre kesici hatası sayılmaz; son yanıt için ek model çağrısı yapılmaz, yerel tamamlanmamış durum raporu döner. Yarı açık sağlayıcı kontrolü, yerel reddedilme veya iptal sonrası yalnız kendi kilidini serbest bırakır. Altı regresyon senaryosu eklendi; PR/CI ve yayın ayrı doğrulanmalı.

- #1545 (194a6ca): dört zorunlu PR kontrolü başarılı ve squash merge tamamlandı ([CI](https://github.com/umitalgan061-sudo/hafize/actions/runs/49739270921)); yeni Render yayını henüz doğrulanmadı.
- Görev sonuçları takip paketi: tüm araç denemeleri başarısız olduğunda bildirim bunu açıkça söyler. Çelişkili veya sayısal olmayan kanıt kayıtları yeni yazımda, yedek alımında ve UI'da reddedilir; görev metni korunur. Boş/geçersiz araç adları başarı kanıtı sayılmaz. Dört regresyon senaryosu eklendi; CI ve yayın ayrı doğrulanmalıdır.

- #1544 (bea887c): dört zorunlu PR kontrolü başarılı, ana dala squash merge edildi. Ana dal CI ve Render yayın kanıtı henüz ayrı doğrulanmalı.
- Takip paketi: bir yanıttaki tıklama ve form doldurma iddiaları artık ayrı ayrı denetlenir; önceki başarılı araç sonuçları sonraki başarısız veya kanıtsız tarayıcı denemesinden sonra kullanılmaz. Aynı türde birden fazla iddia tek uyarı olarak gruplanır. Bu, işlem türü kanıtıdır; hedef öğe veya sayfa içeriğinin bağımsız doğruluğunu garanti etmez. Yeni regresyon testleri eklendi; CI ve yayın durumu ayrıca doğrulanmalıdır.

- ChatGPT takip geliştirmesi: Türkçe niyet sınıflandırıcısı açık sayfa/sekme açma isteklerini ve yağış sorgularını tanır; GitHub geliştirme komutları ile tarayıcı komutlarını ayırır. Bu değişiklik yalnız niyet gözlemini etkiler; ajan araç yetkisi veya yönlendirme politikası değişmez. Mevcut 94 örnek ve tarihsel 32 örnek, bağımsız kural denetiminde sırasıyla 94/94 ve 32/32 (önce 29/32); ikinci küme artık bağımsız genelleme ölçümü değildir. Ek regresyon testleri eklendi. Zorunlu CI ve canlı yayın kanıtı ayrı doğrulanmalıdır.

- Claude'un 23 ana dal değişikliği ve 18 dağıtımı [tek tek karşılaştırıldı](docs/HAFIZE_DEVIR_2026-12-16.md). 04.00 bakım günlüğü, yedek okuma kanıtı ve canlı sürüm kimliği kontrol edildi.
- #1538 ve #1539 yönetim isteklerinin iptalini ve sesli uyandırmada mevcut taslağı koruyor. #1540 Android yerel asistan geçişi, bildirim, kilit ve turuncu kenarı güçlendirdi.
- #1541 ajan kanıtını, tarayıcı beklentisini, araştırma kaynaklarını ve NVIDIA bekleme sınırını düzeltti. #1542 gece denetimini, bellek kullanımını, görev onayını ve yönetim görünümünü güncelledi.
- Son uygulama sürümü `5d91638` için [ana dal kalitesi](https://github.com/umitalgan061-sudo/hafize/actions/runs/49732861526) başarılı. 324 dosyada 2.316 test geçti.

Her önemli adımdan sonra güncellenir. En yeni kayıt en üstte.

## 2026-12-14

- 4. aşama, `claude-android-tts` dalı (#1393 + `main` üzerine, ana dala birleşmedi): Android pilotuna isteğe bağlı sesli yanıt eklendi. Yalnız cihazda yüklü ve ağ gerektirmeyen Türkçe ses kullanılıyor; dinleme sırasında konuşmuyor; uzun yanıt cümle sonlarından bölünüyor (`SpeechTextTest`). GitHub Actions koşusu 49296534936: birim testleri, lint ve debug APK geçti (APK SHA-256 `9e2257c0…27ca`, yalnız test anahtarıyla imzalı). Android kodu ana dala ancak #1393 birleşince girebilir; bu karar Ümit'te.
- PR #1455 (`8bbebdb`): yeni `geo_layer_check` aracı bir WMS/WFS servisindeki katmanları tek tek sınıyor (WMS için 16x16 GetMap, WFS için tek nesnelik GetFeature). Aynı sunucuya en fazla iki istek, 250 ms aralıkla; 90 saniyede bitmeyenler "denenmedi" yazılıyor; 254 gibi çok katmanlı servisler `offset`/`nextOffset` ile parça parça denetleniyor. Canlıya alındı (sürüm işi 49295316490), SHA ve üç işlev kontrolü doğrulandı.
- Yerel tarayıcı yardımcısı (`browser-worker/local-companion.mjs`) incelendi: yalnız 127.0.0.1 dinliyor, köken listesi ve oturumluk eşleşme kodu var, çıkış yalnız harita alan adlarına 443 portundan sabit IP ile; işletim sistemi veya dosya erişimi yok. Değişiklik gerekmedi.
- PR #1453 (`c7a8ec9`): harita servisi denetimi (`geo_capabilities`, `geo_capabilities_batch`) artık yalnız herkese açık adreslere bağlanıyor; her yönlendirmede ve bağlantı anında denetleniyor (önceden yönlendirme veya özel adrese çözülen ad ile iç ağa ulaşılabiliyordu). Toplu denetim bir harita sunucusuna aynı anda en fazla 3 istek gönderiyor; süre sınırında denenemeyen servisler "denenmedi" olarak raporlanıyor, "tamamlandı" denmiyor (3. aşama). Canlı: sürüm işi 49292899117, üç işlev kontrolü geçti.
- PR #1451 (`5e37eba`): `web_page_render` isteğe bağlı salt okunur sayfa yapısı (`dom`: başlık, bağlantı, düğme, form alanı; alan değerleri okunmaz) ve ağ özeti (`network`: ana makine, yol, tür, durum, boyut; engellenen istek sayısı) veriyor. Sorgu dizeleri, başlıklar ve çerezler dönmüyor (bulgu 32, 3. aşama). Gerçek Chromium testi CI'da koştu. Canlı: sürüm işi 49290974241, üç işlev kontrolü geçti.
- 6. aşama: `scripts/test-tool-runtime.mjs` onarıldı ve "Full regression suite" işine eklendi. İzin listesi gerçek 51 araçla güncellendi (eklenen 10 aracın izinleri tek tek incelendi). Ana ajanın `repo.read` izni bilinçli (#1386), bu yüzden "izinsiz ajan GitHub okuyamaz" kontrolü artık bu izni olmayan bir uzman ajanla yapılıyor. Aynı PR, #1458'deki gecikme adımının matris olmayan işte hiç çalışmamasına yol açan koşulu da düzeltti.
- PR #1448 (`a53d75d`): derin araştırmada sayısal bir iddia, yalnız o sayıyı metninde gerçekten içeren kaynağa atıf yapabiliyor; desteksiz iddia rapordan çıkıyor ve "boşluklar" kısmında sayısı yazılıyor (2. aşama).
- PR #1449 (`ec31c0e`): büyük ekli dosyadan bölüm seçerken sorunun nadir terimleri daha ağır sayılıyor (IDF); her sayfada geçen bir kelime asıl cevabın bulunduğu bölümü geride bırakamıyor (2. aşama).
- `ec31c0e` canlıya alındı (sürüm işi 49288619222): SHA doğrulandı, üç işlev kontrolü geçti. `a53d75d` için `main` kalitesindeki tek Windows tarayıcı başlatma zaman aşımı bir sonraki koşuda geçti (son 30 koşuda 28 başarılı).
- PR #1446 (`dd686e7`): üye cihaz paneli (60 sn) ve üye izin okuması (30 sn) süreç içi önbellekte; her değişiklik önbelleği temizliyor (bulgu 2, 4). Canlı: sürüm işi 49285715762, üç işlev kontrolü geçti.
- Bulgu 25: Ümit "Hafize Main Protection" kural setini kurdu; kurallar GitHub API ile doğrulandı.
- Bulgu 16: eski depoda günlük kendini geliştirme dallarının push derlemesi kapatıldı (eski depo PR #13); eski site ve sunucular değişmedi.
- PR #1439 (`58df36d`): model kimlikleri tek dosyada (bulgu 28).
- PR #1440 (`5df85e2`): NVIDIA arka plan işleri için günlük pay (varsayılan 2.000 çağrı, UTC günü); dolunca arka plan ertesi güne kalır, ön plan etkilenmez.
- PR #1441 (`134435a`): yayından sonra gerçek işlev kontrolü (bulgu 26).
- PR #1442 (`70239a4`): Android APK artık "imzasız" değil, doğru biçimde "debug anahtarıyla imzalı" olarak raporlanıyor; apksigner ve aapt2 doğrulaması, SHA256SUMS, 30 gün saklama.
- PR #1443 (`60cfa73`): kural dosyası tek kaynak, 3000+ satır şartı kaldırıldı (bulgu 13).
- PR #1444 (`286e120`): APK doğrulama özeti iş günlüğüne de yazılıyor.
- `60cfa73` canlıya alındı (sürüm işi 49283092927): SHA doğrulandı, üç işlev kontrolü geçti.
- Bulgu 24 karar: arka plan işçisi bilerek tek iş. Bulgu 25: kural seti yazımı GitHub tarafından bu ortama kapalı, kurulum Ümit'te. Bulgu 16: salt okunur denetim yapıldı, karar Ümit'te.
- PR #1433 (`cf37d14`): ajan çalıştırması başına NVIDIA çağrı bütçesi (bulgu 17).
- PR #1434 (`f51eeee`): anonim /api/health yalnız kısa genel görünüm (bulgu 35).
- PR #1435 (`88480fc`): büyük statik dosyalar akışla, sıkıştırma önbelleği bayt sınırlı (bulgu 27).
- PR #1436 (`de88f21`): kalıcı görsel ve belge hesap sınırları ücretsiz Upstash boyutuna göre düşürüldü, veri silinmedi (bulgu 30).
- PR #1437 (`1fe4c2f`): Upstash hesap deposu duraklamışken sağlık ucunda auth uyarısı (bulgu 29).
- Bulgu 34 için karar: değiştirilmedi (gerekçe `HAFIZE_KNOWN_ISSUES.md`). 24, 28 → 2. aşama; 32 → 3. aşama; 31, 33 → 6. aşama.
- PR #1425 (`37df4e4`): kalıcı kayıt erişilemezken görev kurtarma, tarayıcının şifreli kapsülüne "doğrulanmamış" işaretiyle düşüyor (bulgu 22).
- PR #1426 (`15ed1ff`): sohbet eşitleme dizini ve izleme sonuçları 5 dk önbellekten; yoklamalar her seferinde Upstash'e gitmiyor (bulgu 19).
- PR #1427 (`d840284`): tarayıcı işçisi imajı bellek modülünü kopyalıyor; imaj içe aktarma testi (bulgu 12).
- PR #1428 (`44debf6`): kişinin seçtiği model varsayılan zincirden önce deneniyor (bulgu 15).
- PR #1429 (`e63774c`): arka plan model yoklamaları uyanışta değil, ilk oturum açmış istekten sonra başlıyor (bulgu 18).
- PR #1430 (`511816a`): 1 Ocak sonrası şifreli yedeğin gerçekten çalıştığının kanıtı: yükleme geri okunup çözülüyor ve karşılaştırılıyor; yönetim merkezinde görünür, sahip elle de denetleyebilir.
- PR #1431 (`74fa8d5`): ücretsiz Android derleme ve test iş akışı (GitHub Actions, imzasız debug APK, gizli anahtar yok).
- ChatGPT geliştirme geçmişi dosyası okundu ve GitHub ile karşılaştırıldı; plan `HAFIZE_MASTER_PLAN.md` içinde güncellendi. #1391 ve #1392 canlı sürümün içinde; #1393 açık.
- #1393 güncel `main` ile birleştirilip (`hafize/claude-android-build-check`) GitHub Actions'ta derlendi: birim testleri, debug APK ve lint geçti (koşu 49274855897). İmza ve gerçek cihaz testi yapılmadı.
- Devir doğrulaması yapıldı (ayrıntı `HAFIZE_HANDOVER.md`).
- PR #1409 merge edildi (`db41b19`): #1408'in kırdığı hesap kesintisi testi onarıldı; yönetim merkezi kesintide açıklayıcı 503 sayfası gösteriyor; istemci oturum kontrolü 20 sn bekliyor ve 2/5/15/30 sn aralıklarla yeniden deniyor. Bulgu 3 tamamlandı, bulgu 5 kısmen.
- PR #1410 merge edildi (`1042067`): polling isteklerinde Upstash denetim yazımı 15 dakikada bire indi, tüm Upstash çağrıları tek devre kesicisinden geçiyor. Bulgu 1.
- PR #1411 merge edildi (`161650b`): bu belge seti.
- Bulgu 4 için karar: oturum güvenliğini zayıflatan Upstash'siz yedek yapılmadı (ayrıntı `HAFIZE_KNOWN_ISSUES.md`).
- PR #1412 (`e6147d0`): Upstash açılışta erişilemezse sunucu çökmüyor; zamanlamalar duraklayıp kendiliğinden yeniden bağlanıyor (bulgu 7).
- PR #1413 (`6d3e122`): avatar tercihleri 5 dk okuma önbelleği (bulgu 2, kısmen).
- PR #1414 (`444c3a5`): Upstash günlük komut bütçesi, kaynak bazında ölçüm, bütçe aşılınca arka plan durur; yönetim panelinde görünür (bulgu 21).
- PR #1415 (`c5109d8`): NVIDIA canlı model kataloğu, önbellek ve yedek zincir (bulgu 14).
- PR #1416 (`a334fa5`): model ve ajan listesi otomatik yeniden deneme (bulgu 5).
- PR #1417 (`ebdfb29`): hafıza, kural ve görev sonuçlarının şifreli Upstash anlık görüntüsü; önce birleştir, sonra yükle (bulgu 6; Upstash kotası 1 Ocak'ta açılınca etkin).
- PR #1418 (`3b762c8`): sohbetler 6 dk sessizlikten sonra hafızaya işleniyor, Render uykusundan önce (bulgu 23).
- PR #1419 (`705c24f`): geç kalan zamanlayıcının kaçırdığı cron dakikası telafi ediliyor (bulgu 8).
- PR #1420 (`2b0e92f`): NVIDIA 429'u anahtar sınırı sayılıyor, tüm model zinciri yakılmıyor (bulgu 10).
- PR #1421 (`7807055`): NVIDIA isteklerine anahtar başına dakikalık bütçe (varsayılan 36/dk), ön plan en çok 8 sn bekler (bulgu 9).
- PR #1422 (`75eb0f7`): sunucuda Chromium açılmadan önce konteyner belleği kontrol ediliyor, yalın Chromium bayrakları (bulgu 11).
- PR #1423 (`5ae3516`): vadesi gelmemiş zamanlamalar için Upstash okunmuyor (bulgu 20).
- Canlıya alındı: Render `5ae3516`, sürüm işi 49269470551 doğruladı (2026-12-14 10:54 UTC). Önceki canlı `f454acb`.
- Bulgu 16 (eski Firebase uygulaması): kod `hafize-siteler` deposunda; bu depo bu çalışmaya bağlı değil, ayrı karar gerekiyor.

## 2026-12-14 akşam (dokuz maddelik devam programı)

- #1393 (`0005a06`): Android temeli güncel `main` ile birleştirildi; dört zorunlu denetim ve Android testi yeşildi. Yalnız `mobile/android` ve belge; canlı sunucuyu değiştirmez.
- #1461 (`4564d21`): Android'de isteğe bağlı sesli yanıt (cihazdaki Türkçe ses, bulut yok). `main` üzerinde Android derlemesi 49338503267 başarılı, debug APK SHA-256 `b73b7454…1d05`. Gerçek telefonda denenmedi.
- #1462 (`02d22de`): şifreli yedek için gizli GitHub deposu (birincil) ve Upstash (ikinci kopya, kota dönünce birleştirilir). Gizli değerler şifrelemeden önce çıkarılıyor; yükleme ve kopya durumu yönetim merkezinde. Canlıda etkin değil: Ümit'in deposu ve anahtarı gerekiyor (`docs/HAFIZE_BACKUP_GITHUB.md`).
- #1463 (`23319e9`): sunucu uyanınca kaçan zamanlanmış kural (son 12 saat) bir kez çalışıyor, eskileri raporlanıyor; tekrar yok. Uyandırma için önerilen ücretsiz yol ve kurulum `docs/HAFIZE_SCHEDULER.md`.
- Canlıya alındı: Render `23319e9`, sürüm işi 49341448580 SHA'yı ve üç işlevi doğruladı.
- Eski açık PR'lar: #1390 zaten `main`'deydi, nedeni yazılarak kapatıldı. Kalan 23 PR'ın ilk sınıflandırması `docs/HAFIZE_OLD_PR_REVIEW.md`'de.

## Sıradaki adım

Eski PR'lardan taşınacak adaylar (öncelik: #1135, #1255, #914, #1271, #1286, #1283, #1015), Android 30 alt sistem incelemesi, Zekâ motoru, tarayıcı eylemleri, proaktif görev önerileri ve altı paketin tam eksik analizi. Ümit'ten beklenenler: yedek deposu ve anahtarı, cron-job.org uyandırması.

### 16 Aralık 2026 — Kontrol noktası güvenilirliği takip paketi

Mevcut SQLite ajan kontrol noktalarında 20'yi aşan belirsiz mutasyon listeleri yeni tur ve kurtarma kapsülünde sessizce kesiliyordu. Yeni kayıt kabulü ve mutasyon ön kaydı sınırda açıkça reddedilir; mevcut kayıt korunur. Eski yerel görev kayıtlarının otomatik 30 günlük silinmesi kaldırıldı; mevcut 2000 kayıt/sahip sınırı yeni yazımı durdurur. Aşırı eski/geçersiz kapsül sınırları korunur. Dört regresyon testi eklendi, CI bekleniyor. Bu değişiklik tüm uzman grafiğinin kalıcı saklanması veya Render disk kaybından kurtarma değildir. Redis saklama politikası değişmedi.


### 16 Aralık 2026 — Bağımlılığa göre hazır uzman yürütme

#1550 ve #1551 birleştirildi. Mevcut salt-okunur uzman grafiğinde topolojik dalgalar yalnız doğrulama için kullanılır; her düğüm sadece kendi ön koşullarının sonucunu bekler. İlgisiz yavaş uzman hazır sentezi engellemez. Her düğüm tek çağrı yolu, mevcut ortak bütçe, yetki, kayıt ve iptal sınırlarıyla çalışır. İki çevrimdışı kabul testi: yavaş bağımsız dal ve iptal sırasında bekleyen dal. Kalıcı grafik, otomatik alternatif uzman seçimi ve gerçek model kalitesi bu paketin kapsamı değil. CI ve canlı yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Açık onaylı embedding geçişi

Mevcut özel hafıza için kullanıcı başlatmalı geçiş akışı eklendi. Yalnız yapılandırılmış hedef model, en çok iki kayıt/işlem, tek eşzamanlı işlem ve 30 sn bekleme. Model kimliği ve boyut/sonluluk kontrolü, eski vektörü ancak yeni vektör geçerli ve kayıt değişmemişse atomik değiştirme. Ortak/kamu kayıtları ve bağlayıcı oturumu kapsam dışı. Sağlayıcıya gönderilebilecek not metni için UI açık onay ister; otomatik eski kayıt aktarımı yok. Yeni servis, ücret, anahtar veya izin yok. Gerçek sağlayıcı ile geçiş kullanıcı onayı ve erişim gerektirir; sentetik testler kalite ölçümü değildir. CI ve yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Güvenli uyarlanabilir uzman sentezi

Mevcut agent_delegate görev grafiğinde yalnız araçsız rapor sentezi için isteğe bağlı yedek uzman ve farklı gerçek model kimliği koşulu. Yedek görev grafiğinde başka yerde kullanılamaz, ek araç yetkisi taşıyamaz; yalnız eksik/geçersiz model yanıtında veya aynı model kimliği tespitinde bir defa denenir. Kota, iptal, yetki ve belirsiz araç hatasında tekrar yok. Her deneme mevcut ortak bütçe ve kayıt yolundan geçer, sonraki rapor gerçek uzman kökenini taşır. Farklı model kimliği olgusal doğruluk veya bağımsız kaynak kanıtı değildir. Çevrimdışı regresyonlar eklendi, gerçek sağlayıcı ölçümü ve korumalı yayın ayrı doğrulanmalı. Kalıcı uzman grafiği henüz açık.

### 16 Aralık 2026 — NVIDIA Decider erişim ve karar sözleşmesi

#1550–#1555 birleşmiş; Render son kaydı `2c77b5e`, 13.05.55 İstanbul. Ana dal kalite koşusu 49770325088: 2370/2370, 326 dosya, dört zorunlu denetim. Takip paketi: Perplexity Decider v1.3 için resmi `/v1/decisions` bağlantısı mevcut doğrudan NVIDIA laboratuvarına eklendi. Yalnız açıkça istenen, sabit sentetik iki zıt soru, tek ortak kota çağrısı. Cevap şeması, model kimliği, token sayıları ve olasılıklar doğrulanır; uygulama eşikleri 0.8/0.2, yetki veya gerçek doğruluk kanıtı değil. Sonuç önbelleği ve mevcut depo, 403 erişim reddi ve 429 bekleme. Kullanıcı metni gönderilmez; otomatik karar/yazma veya model terfisi yok. Canlı erişim, ücretsiz koşullar ve yeni CI doğrulanmadı.


### 16 Aralık 2026 — GLiNER2 sentetik erişim ve sözleşme denetimi

#1556 Decider korunarak mevcut NVIDIA laboratuvarına gliner2_probe eklendi. Resmi ücretsiz uç nokta ve Fastino span sözleşmesi incelendi; yalnız sabit yapay İngilizce e-posta ve telefon örneği gönderilir, özel metin kabul edilmez. Doğru model, etiket, metin, konum ve güven skoru denetlenir; iki tam eşleşme ve sıfır ek tespit gerekir. Sadece sonuç sayıları ve zaman kaydedilir. Mevcut ortak bütçe, devre kesici ve açık kullanıcı test yetkisi geçerli. Genel sohbet adaylarından çıkarıldı. Gerçek sağlayıcı çağrısı, Türkçe doğruluk ve gerçek özel veri anonimleştirmesi doğrulanmadı; mevcut yerel credential politikası değiştirilmedi. 1B rerank ücretsiz endpoint belgede mevcut değil, yeni ücretli çağrı yapılmadı. CI ve canlı yayın ayrıca doğrulanmalı.


### 16 Aralık 2026 — Araştırmada kopya kanıtı ağırlıklandırma

Mevcut araştırma motorunda aynı alan adı ve yeterince uzun birebir kaynak metni parmak izi geçişli kaynak grupları oluşturur. Grup başına bir ağırlık, güven puanında kopya şişmesini engeller. Çelişkili iki iddianın aynı metne dayanması halinde hüküm verilmez. Atıflar ve bibliyografya korunur, kullanıcıya kopya uyarısı verilir. Kopya grubunda tarih en erken bilinen tarihle sınırlandırılır. Bu yalnız birebir/boşluk normalize edilmiş metin eşleşmesidir; benzer haberlerin köken bağımsızlığını veya olgusal doğruluğu kanıtlamaz. Yeni API çağrısı yok. Çevrimdışı grup, çelişki ve uçtan uca araştırma testleri eklendi. CI ve yayın ayrıca doğrulanmalıdır.


### 16 Aralık 2026 — Zekâ programı: ilk dört adım (#1568–#1572)

- **#1568 (canlı, 88b41b1):** Upstash'e ağ hiç ulaşamadığında da doğrulanmış sahip yerel oturumla girebiliyor; diğer hesaplar kapalı kalıyor. `scripts/test-owner-login-upstash-network-cut.mjs` CI'da.
- **#1569 (canlı, e6365b1):** Türkçe niyet anlama. Dolaylı anlatım, yazım hatası, kısaltma, önceki tura gönderme, çoklu istek, tercih ve önceki kararlarla çelişki okunuyor. 116 kabul + 44 ayrı senaryo. Eski sınıflandırıcı 46/101; ayrı kümede ilk ölçüm 37/44 (%84), dolaylı anlatım 0/4. Ayar sonrası 44/44 olduğu için bu küme artık eğitim sayılır; bir sonraki turda yeni ayrı küme gerekir.
- **#1570 (canlı, e6365b1):** Güvenle anlaşılan selamlaşma ve teşekkür modele araç listesi olmadan gider: istek 67 KB yerine 35 KB. Canlı kontrol: açılış 8,4 sn, 142 MB / 512 MB, şifreli yedek geri okundu.
- **#1571 (birleşti, yalnız test ve belge):** Hafize Intelligence Benchmark, 19 alan; deterministik, simülasyon, gerçek model ve kullanıcı kabulü ayrı katmanlar. İlk ölçüm: 540/540 deterministik, 7/8 simülasyon. `scripts/test-nested-delegation.mjs` başarısız (görev devri çalıştırıcısında, kök neden ayrılmadı). Gerçek model katmanı kota koruması için çalıştırılmadı.
- **#1572 (birleşti, canlıya bir sonraki paketle):** Merkezi araç yetenek kataloğu. 47 aracın her biri için eylemler, parametreler, izin, oturumdaki gerçek durum, maliyet sınıfı, doğrulama yöntemi, başarı ölçütü, hata kodları ve katalogda gerçekten bulunan alternatifler. Çalışma kaydı `ok` yerine `executed` veya `verified` yazar; `verified` sonucun içinde kanıt ister. İsteğin gerektirdiği araç oturumda yoksa model bunu söylemesi ve kullanmış gibi davranmaması için not alır.
- **Uzun görevlere sonradan talimat (Zekâ 6):** Çok adımlı bir görev çalışırken kullanıcının eklediği talimat görevi baştan başlatmadan bir sonraki turda kısıtlara katılır ve değerlendirici onu görür. Tekrarlanan talimat yok sayılır, bitmiş göreve talimat eklenmez (yeni görev olur), duraklatılmış görevde saklanıp sürdürmede kullanılır. `POST /api/orchestrator/runs/:id/instructions` ve `orchestrator_resume` aracının `instruction` alanı.
- **Proaktif takiplerin yönetimi (Zekâ 7):** Öneri kartı tıklanmadan hiçbir kayıt oluşturmaz (mevcut). Oluşturulan takip artık duraklatılıp sürdürülebiliyor ve koşulu ya da kaynakları düzenlenebiliyor; kaldırma zaten vardı. Durumlar ayrı: öneri, etkin, duraklatıldı, kaynak kanıtı bulundu, sona erdi. Düzenleme 7 günlük bitiş tarihini uzatmaz, böylece arka plan okumaları sınırlı kalır. `PATCH /api/task-results/watches/:id`.
- **Yönetim paneli (Zekâ 11, ilk adım):** Gözlem bölümündeki araç tablosu artık "çalıştı" ile "doğrulandı"yı ayrı gösteriyor; doğrulandı yalnızca sonucun kendi kanıtı olduğunda sayılıyor. Gereken aracı o oturumda bulunmayan istekler eksik yetenek türüne göre sayılıyor. Hepsi sunucunun kendi ölçüm kayıtlarından gelir; tahmin veya örnek veri yok.
- **Uyarlanabilir zekâ (Zekâ 3, ilk adım):** Araç turu sayısı artık işin türüne göre belirleniyor. Sohbet en çok 3, tek bir sorgu en çok 8 araç turu başlatabiliyor; derin araştırma, çok adımlı iş, geliştirme ve önceki göreve dayanan mesajlar sunucunun tam sınırını koruyor. Bütçe dolduğunda kullanıcı yine araçsız yazılmış bir son yanıt alıyor. Her turun bütçesi ve kullandığı tur ölçüm kaydına yazılıyor. Amaç basit sorularda gereksiz model çağrısı yapmamak.
- **Türkçe niyet anlama, ikinci ölçüm (Zekâ 1–2):** Kabul kümesindeki iki bilinen hata giderildi (116/116): araştırmadan sonra "bunu rüzgarla karşılaştır" artık araştırma olarak, "Render'da açılış süresi ... analiz et ve düzelt" geliştirme ve derin iş olarak okunuyor. Kurallara göre ayarlanmamış 44 senaryoluk ikinci ayrı küme yazıldı; ilk ölçüm **34/44 (%77)**. Zayıf alanlar ağır yazım hatası, dolaylı hava sorusu ve önceki işe gönderme. Bu kaçırılanlar bilerek düzeltilmedi; test yalnız gerilemeyi engelliyor.
- **Türkçe genelleme (Genelleme programı 1–2):** 160 yeni senaryo yazıldı (toplam 364) ve eğitim, geliştirme, regresyon ve bağımsız test kümelerine ayrıldı. Okuyucuya normalleştirme (İngilizce ve karışık kelimeler, okunuşa göre yazım, konuşma ekleri), yalnız gerektiğinde çalışan yazım düzeltme, kavram kuralları ve eğitim örneklerine benzerlik eklendi. İkinci ayrı küme 34/44'ten 44/44'e, üçüncü 69/102'den 101/102'ye çıktı (ikisi de artık geliştirme kümesi). Kurallardan sonra yazılan bağımsız test kümesinde tek ölçüm **42/58 (%72,4)**; %95 hedefine ulaşılmadı. Belirsiz okumalar ek model çağrısı yapmadan ana modele bütün araçlarla bırakılıyor.
- **Türkçe genelleme 2. tur (Genelleme programı 1):** Önce yeni bağımsız test kümesi (`tr-holdout-5`, 80 örnek, 7'si araç tetiklememesi gereken sohbet) yazılıp kapalı tutuldu. Kurallar dördüncü küme ve yeni geliştirme kümesi (`tr-dev-5`, 53 örnek) ile anlam çerçeveleri olarak yazıldı: sorulan hava durumu, zamanı verilmiş kaçırma kaygısı, saklanmak üzere verilen bilgi, yazılım belirtisi, satın alma seçimi, ekran ve uyanma rahatsızlığı, beklenen belge, önceki sonucu değiştiren kısa istek ve sıra sözcüğüyle seçim. Bağımsız test: **63/80 (%78,8) → 68/80 (%85,0)**; %95 hedefine ulaşılmadı. Sohbet örnekleri 7/7 araçsız kaldı. Toplam senaryo 497. Ek model çağrısı yok.
- **Dinamik araç bütçesi (Genelleme programı 4):** #1576'daki 3 ve 8 turluk sınırlar artık başlangıç bütçesi. Tur her yeni araca ulaştığında veya doğrulanması gereken bir yazma yaptığında bütçe 4 tur (selamlaşmada 2) uzar; en çok 3 kez ve sunucu sınırına kadar. Aynı araçları tekrarlayan, aynı çağrıyı yineleyen veya hiçbir çağrısı başarılı olmayan tur uzatılmaz. Uzatma, çalışmanın model çağrısı bütçesinde son yanıt için bir çağrı kalmıyorsa veya NVIDIA'nın dakikalık ücretsiz sınırında yer yoksa yapılmaz. Bütçe dolunca son yanıt işin bittiğini iddia etmez; neyin kaldığını ve "devam et" ile tam bütçeyle sürdürüleceğini söyler. Her karar `hafize.agent.round_budget` kaydına ve tur ölçümüne yazılır.
- **Benchmark 2.0 (Genelleme programı 3):** Zekâ ölçümünün 19 alanı artık her katman için süre, gerçek model çağrısı sayısı ve hata türlerini de kaydediyor. Deterministik, simülasyon, gerçek model ve kişi/cihaz onayı katmanları ayrı kalıyor. Yönetim merkezindeki Zekâ ölçümü bölümü en yeni sürüm ölçümünü alan alan, gerçek kullanımı da niyet başına ayrı bir tabloda gösteriyor. İlk 2.0 ölçümünde deterministik 59 dosyanın hepsi geçti; simülasyonda 9 betikten 8'i geçti; gerçek model katmanı kota korunduğu için çalıştırılmadı. Kalan simülasyon hatası iç içe uzman çağrısı betiğinde ve önceki ölçümde de vardı.
- **İlk yanıt süresi ve model çağrısı (Genelleme programı 5):** Her ajan turu artık ilk yanıt metninin istemciye ne zaman çıktığını ve kaç model çağrısı kullandığını kaydediyor (`answer.first_text_ms`, `model.calls`, `answer.streamed_live`). Yönetim merkezindeki Benchmark 2.0 gerçek kullanım tablosu niyet başına ilk yanıt p50/p95 ve toplam model çağrısını gösteriyor; ölçülmemiş eski turlar "ölçülmedi" kalıyor. Gerçek NVIDIA model karşılaştırması bu oturumdan koşulamadı (anahtar yalnız Render'da); model sırası değiştirilmedi.
- **Kontrollü öğrenme (Genelleme programı 9):** Yönetim merkezindeki Kontrollü öğrenme bölümü son 7 günün turlarını yedi sorun türüne ayırır: beğenilmeyen yanıt, çözülemeyen yanıt, araç hatası, eksik araç, belirsiz niyet, niyet ile kullanılan aracın uyuşmaması ve araç turu bütçesinin dolması. Her tür için önerilen iyileştirme yolu (regresyon senaryosu, yönlendirme, model, araç, bütçe) gösterilir. Sayımda metin kullanılmaz; beğenilmeyen yanıt yalnız sizin kendi geri bildiriminizden sayılır. Bir isteği örnek olarak vermek için metni yazıp beklenen niyeti seçer ve izin kutusunu işaretlersiniz; izin yoksa kayıt yapılmaz. Örnek sahibinin anahtarıyla şifreli saklanır, istenince silinir. Sahip örneği onaylar veya yok sayar. Onay hiçbir şeyi kendiliğinden değiştirmez: onaylanan örnekler değerlendirme kümesi biçiminde dışa aktarılır ve kümeye ancak PR ile, CI geçince eklenir. Hafize bu yolla kendi kurallarını, izinlerini veya güvenlik ayarlarını değiştiremez. Örnekler şifreli yedeğe henüz dahil değil; Render uykusunda kaybolmaması için onaylananları dışa aktarmak gerekir.
- **Hey Hafize model hattı (Genelleme programı 7):** `mobile/wake-model/hey_hafize.py` izin ve lisans denetimi, konuşmacıya göre bölme, gürültü karıştırma, eğitim, int8 nicemleme, ölçüm ve model kartını tek komutta yapıyor. Özellik hesabı uygulamadaki MFCC ile aynı; bu, Android testlerinin okuduğu bir altın dosyayla her derlemede denetleniyor. Uygulamadaki `TrainedKeyword.kt` modeli ancak SHA-256, biçim, `synthetic=false` ve kendi kapıları (en az 20 konuşmacı, 100 test klibi, 5 saat olumsuz ses, en çok %10 kaçırma, saatte en çok 0,5 yanlış uyanma) tutarsa yüklüyor; tutmazsa kişisel modele dönüyor. Lisanslı Türkçe hazır model bulunamadığı ve izinli gerçek veri olmadığı için **uygulamada eğitilmiş model yok**; sentetik deneme her zaman "hazır değil" çıkıyor. Fiziksel cihaz deneme adımları `mobile/wake-model/README.md` içinde.
- **Görev takibi (Genelleme programı 8):** Yönetim merkezindeki Çok adımlı görevler bölümü her görev için kaç adımın bittiğini, onay bekleyen ve hata veren adım sayısını gösterir. Ayrıntı; şimdi çalışan, sıradaki, onay bekleyen, başarısız ve tamamlanan adımları, eklenen talimatları ve sonucu listeler. Çalışan görev Duraklat ile bir sonraki kayıt noktasında durur; Sürdür ile kaldığı yerden devam eder ve tamamlanan adımları yeniden çalıştırmaz. Talimat ekle çalışan, duraklatılmış veya kesintiye uğramış göreve talimat ekler. Sürdürme yalnız arka plandaki salt okunur araştırma görevlerinde açıktır; böylece hiçbir yazma işlemi tekrarlanamaz. Bütçesi biten, bitmiş, onay bekleyen veya yazma sonucu belirsiz görev sürdürülemez ve nedeni gösterilir. Acil durdurma açıkken sürdürme reddedilir. Görev kaydı veritabanındadır; sunucu yeniden başlasa da geçmiş kalır ve görev sürdürülebilir. Render'ın ücretsiz planında disk uyku sırasında silindiği için kayıt şifreli yedekten geri gelir; geri gelen görev yalnız tekrarlanması güvenli okuma adımlarından oluşuyorsa sürdürülebilir, değilse yalnız geçmiş olarak gösterilir. Sohbetteki tek turlu görevler bu bölümde değil, sohbetin kendisinde kalır.
- **Gerçek tarayıcı testleri (Genelleme programı 6):** Hafize'nin gezinme kodu artık GitHub Actions'ta Linux ve Windows üzerinde gerçek Chromium ile sınanıyor. 16 senaryonun hepsi iki sistemde de geçti: okuma, gölge DOM, erişilebilirlik ağacı, tıklama, kaydırma, sayfa değişimi, onaylı ve onaysız form, parola alanı, sekmeler, indirme, ağ hatası ve kurtarma, geç yüklenen sonuç ve yerel adresin engellenmesi. Sayfalar testin kendi sunduğu yerel test sayfaları; genel bir siteye gidilmiyor, erişim sınırları aşılmıyor. Sonuçlar "gerçek tarayıcı" olarak ayrı raporlanıyor, simülasyon testleriyle karışmıyor. Yerel yardımcı (local companion) üzerinden gerçek kullanıcı bilgisayarında test henüz yapılmadı.
- **Ortak canlı sekme ve kontrol devri (17 Aralık, #1619):** Yerel yardımcıda Hafize ile sen aynı Chromium sekmesini sırayla kullanıyorsunuz. Hafize sayfayı rol ve ad olarak okuyup yalnız dar adımlarla (okuma, yazma, seçme, tıklama, onaylı gönderme) çalışıyor; her komut kontrol kuşağı, belge revizyonu, tekil işlem kimliği ve en çok 15 saniyelik süre taşıyor. "Kontrolü devral" çalışan bir Hafize adımını beklemeden anında uygulanıyor ve bekleyen komutları geçersiz kılıyor. Kontrol sendeyken canlı görüntüye tıklayıp klavyeyle aynı sayfayı düzenliyorsun; geri verdiğinde Hafize sayfayı yeniden okuyor ve seçimini değiştirmiyor. Gönderim, sahibin bu revizyona bağlı 30 saniyelik onayı olmadan yapılmıyor. Gerçek Chromium testi Linux ve Windows'ta geçti (20 tur; devir onayı p95 1 ms, elle giriş yanıtı p95 yaklaşık 320 ms). Şimdilik yalnız çevrimdışı test sayfası açılıyor ve Hafize'nin adımları panelde sabit gösterim; sohbet modelinin aynı sekmeyi sürmesi, genel web erişimi ve bulut işçisi güncellemesi açık.

- **Sohbet modeli canlı sekmeyi yönetiyor (17 Aralık, #1621, `e43914a`, canlı):** Sohbete “canlı sekmede …” yazınca panel açılıyor ve eşlenmiş yerel yardımcıdaki sekme kullanılıyor. Her adımda panel sayfayı okuyup “güvenilmeyen veri” etiketiyle sunucuya gönderiyor; model tek bir `browser_step` araç çağrısı (yaz, seç, tıkla, gönder, bitti, sor, durdu) veriyor. Bilinmeyen veya devre dışı hedef, tekrar, ikinci gönderim ve kullanıcının değiştirdiği alanın üzerine yazma hem sunucuda hem panelde reddediliyor. Gönderimden önce onay kartı çıkıyor ve tek gönderim yapılıyor. “Kontrolü devral” bekleyen model adımını iptal ediyor; geri verince Hafize değişiklikleri görüp söylüyor ve devam ediyor. Parola, kod, kart veya kimlik isteyen sayfalar modele hiç gönderilmiyor. Gerçek Chromium testleri Linux ve Windows'ta geçti (betikli politika, LLM değil); üretimde gerçek modelle sahip oturumu denemesi açık.

## 25 Aralık 2026 — canlı ve CI kanıtlı ilerleme

### Birleşen değişiklikler
- #1723 → `73bc9a5fe8609c18243f5d8f6ce6e492d1d047b0`: NVIDIA 401 durumunda ortak anahtarı kullanan NVIDIA modelleri için 6 saatlik sağlayıcı çapında cooldown; bağımsız sağlayıcı fallback'leri korunur.
- #1728 → `4c2623f00ba445dc646860751292e49a1a236587`: noktasız `ı` normalizasyonu sonrası "kodlama ajanları" komutu eşleşmiyordu; regex düzeltildi ve büyük harf/boşluk/soru işareti regresyonu eklendi. Katalog sahip komutuyla salt-okunur; runtime provider seçmez.
- #1729 → `cd8a59af2222115510b7139e4f24ae1774e5af4f`: FreeLLM public provider status snapshot yenilendi. Snapshot tarihine/sayısına sabit testler snapshot kaynağına bağlandı; provider route değişmedi.
- #1731 → `1f35118900fc8d129d77c25faf6095170fd8dea4`: browser-worker uyumluluk denetimi Git SHA karşılaştırması yerine source fingerprint sözleşmesine göre güncellendi.
- #1732 → `fc36a58bccd6e8fa9ca6556b507d1654ae4fa6d4`: Model Lab envanterine lazy, read-only models.dev capability metaverisi eklendi; fiyat/ücretsiz erişim/API yetkisi iddiası yok.

### Kalite ve yayın
- Main CI `51780965390`: Node 24.21, Node 26.10, full Vitest regression ve Windows Chromium geçti.
- #1732 PR CI `51780611856`: aynı dört zorunlu kapı geçti.
- Render ana servis deployment `dep-dcn5jvuk1f9s73fsbing`: SHA `fc36a58...`, durum `live`.
- Korumalı release `51781215380` başarılı tamamlandı; `fc36a58...` için `/api/health/live` yanıtı doğrulandı. Render deploy kaydı da aynı SHA'yı `live` gösteriyor.
- Son 24 saat seçilmiş ERROR/FATAL Render log sorgusu ana servis ve worker için boş döndü. Bu, tüm HTTP isteklerinin hatasız olduğunu kanıtlamaz.

### Henüz doğrulanmayan
Sahip oturumu, gerçek chat/agent/memory/task/connector akışları; Upstash kota/arıza tatbikatı; gerçek GitHub backup read-back/restore; browser-worker runtime fingerprint endpoint'i; 04:00 bakımın gerçek üretim kaydı; iPhone/Android fiziksel cihaz kabulü.

## 25 Aralık 2026 — canlı şifreli yedek kanıtı ek notu

- Render ortam değişkeni denetimi yalnızca **adları** listeledi; değerler okunmadı. Ana serviste `HAFIZE_BACKUP_GITHUB_REPO`, `HAFIZE_BACKUP_GITHUB_TOKEN`, `HAFIZE_MASTER_KEY`, `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_URL_2` adları mevcut. `HAFIZE_BACKUP_PASSPHRASE` adı mevcut değil.
- Korumalı Render release run `51781215380` logu, SHA `fc36a58...` için şu canlı durum kanıtını kaydetti: şifreli yedek **çalışıyor**; son kopya Render'da geri okunmuş ve gönderilen kopyayla aynı bulunmuş. Aynı satır açılış süresini 7,6 sn ve belleği 141 MB / 512 MB gösterdi.
- Bu kanıt, son mevcut kopyanın yazma sonrası geri okunup eşleştiğini (read-back/round-trip) doğrular. **Boş `/tmp` ile yeniden başlatma sonrası tam restore tatbikatı** veya Upstash kopyasının üç yönlü birleştirilmesi değildir.
- Environment değerleri, token kapsamı, hedef depo adı/gizliliği veya yedek içeriği okunmadı. Bu nedenle hedef anahtarlarının varlığına ek olarak gerçek boş-disk kurtarma doğrulaması hâlâ bekler.


## 28 Aralık 2026 — sesli sohbet paketi #1743
- PR #1743 merge edildi: 589c20778ade3b3e29c6b3f305dfd24fc307f126.
- Değişen kod: public/typed/nim-voice.ts, public/typed/voice-mode.ts, public/typed/nim-voice.test.ts; ayrıca mevcut streaming araştırma dokümanı güncellendi.
- NIM batch VAD: 360 ms bounded preroll, onset confirmation, ayrı başlama/devam RMS eşikleri ve 1.3–1.8 sn sınırlı hangover. Bu enerji tabanlı endpoint algılamasıdır; neural VAD değildir.
- AEC tanılaması: requested / supported / applied alanları ayrı; cihaz kimliği ve ham ses dışarı verilmez. Tarayıcının echoCancellation ayarını uyguladığını bildirmesi fiziksel yankı azaltma kanıtı değildir.
- PR push kalite run 52289029030 ve PR kalite run 52289035570: Node 24.21, Node 26.10, full regression, Windows Chromium, typecheck, build, backend startup smoke ve dependency audit başarılı.
- Render Free servisinde autoDeploy=no. Gated release run 52289722008 başarılı tamamlandı; deployment dep-dcp4sr6c6qcc73a6magg live ve SHA 589c20778ade3b3e29c6b3f305dfd24fc307f126 ile eşleşiyor. /release.json ve /api/health/live doğrulandı.
- Fiziksel Android/iPhone testleri yapılmadı. Full-duplex, acoustic AEC, NVIDIA Realtime streaming ve gerçek cihaz gecikme sonuçları ölçülmedi.

- Release doğrulayıcısının anonim GET ölçümleri: açılış 9,1 sn, bellek 126 MB / 512 MB, ana sayfa ortanca 137 ms, sağlık ortanca 132 ms, istek başarı oranı %100, fonksiyon kontrolü 3/3. Bu ölçümler ASR/TTS gecikmesi değildir.
 
## 28 Aralık 2026 — PR #1747 canlı sonucu
- Son main: 5a6f62a188f228a52ade6e10149cd9ef473cee48; PR #1747 merged.
- ASR: resultIndex tabanlı session accumulator, final/interim/stable ayrımı, bounded cross-session finalized-prefix taşıma ve Türkçe düzeltme duraklamaları eklendi. Interim otomatik gönderilmez; son final metin korunur.
- Test: PR kontrolleri ile main kalite #52297339237 başarılı; Node 24.21.0, Node 26.10.0, full Vitest, Windows Chromium, typecheck, production build, backend smoke, dependency audit geçti.
- Render: gated release #52297617186 başarılı; deployment dep-dcp5jjrtqb8s739rh7bg LIVE, SHA 5a6f62a ile eşleşiyor. autoDeploy=no, Free plan, tek instance korundu.
- Canlı metrik: startup 7,5 sn; RAM 148/512 MB; ana sayfa p50 151 ms; health p50 146 ms; anonim istek %100; işlev denetimi 3/3. Bu metrikler ASR/TTS latency değildir.
- Sırada: gerçek Android Chrome/iPhone Safari kabul testleri; fiziksel hoparlör-mikrofon AEC loopback; gerçek sesle WER/CER ve p50/p95. Bunlar yapılmadan full-duplex/AEC veya ASR doğruluğu tamamlandı sayılmaz.
