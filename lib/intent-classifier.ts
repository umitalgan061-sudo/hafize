// Turkish intent classifier for one user message. Rule based and deterministic, so it costs no
// model call and no quota. It does not choose tools or change what the model is offered: the
// agent loop still decides. Its guess is recorded next to the tools the turn actually used, so
// /api/observability/summary shows how often the guess and the real work agree. The labelled
// examples in intent-classifier.test.ts are the offline measurement.

export const INTENTS = ['image', 'develop', 'memory', 'schedule', 'device', 'browse', 'email', 'weather', 'research', 'question', 'chat'] as const;
export type Intent = typeof INTENTS[number];
export type IntentGuess = { readonly intent: Intent; readonly confidence: number };
export type IntentAgreement = 'agree' | 'other_tools' | 'no_tools' | 'not_applicable';

type Rule = readonly [RegExp, number];
const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
const w = (body: string, weight: number): Rule => [new RegExp(B + '(?:' + body + ')', 'u'), weight];
// Situation rules read what the person describes, not a command word: a weather condition asked
// about, a deadline they fear missing, a fact handed over to keep, a software symptom, a purchase to
// choose, a screen or wake-up discomfort. Each needs a frame (a question, a time, a symptom verb), so
// a plain remark ("bugün hava çok güzeldi") stays chat.
const ASKED = '(?:olacak|olur|olmaz|\\p{L}+(?:ır|ir|ur|ür|ar|er) m[ıiuü]|' + B + 'm[ıiuü](?:yım|yim|yum|yüm|yız|yiz|yuz|yüz)?' + E + '|\\?)';
const TIMED = '(?=.*(?:\\d|yarın|bugün|bu akşam|bu gece|sabah|akşam|öğle|gece|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar|haftaya|her gün|her sabah|her akşam|ayın|saat))';
const situation = (body: string, weight: number): Rule => [new RegExp(body, 'u'), weight];

const RULES: Readonly<Record<Exclude<Intent, 'question' | 'chat'>, readonly Rule[]>> = {
  image: [
    // Concept: a card, invitation or cover to prepare is a picture to make.
    w('(?:kart|davetiye|afiş|kapak|banner|poster)\\p{L}* .{0,20}(?:hazırla|yap|çiz|tasarla|oluştur)', 3),
    w('resim (?:patlat|yap|oluştur)', 1.5),
    w('(?:resim|(?<!daha )resmi(?! (?:hale|olarak|dil|yazı|yaz|tatil|kurum|evrak|belge|yazışma))|görsel|görseli|görüntü|logo|logosu|illüstrasyon|afiş|poster|kapak görseli|duvar kağıdı)', 2),
    w('(?:çiz|çizer|çizebilir|tasarla)', 1.5),
    w('(?:diyagram|akış şeması|şema çiz)', 3)
  ],
  develop: [
    w('(?:github|gitlab|depo(?:ya|da|yu|nun)?|repo(?:ya|da|yu)?|pull request|pr(?:ı|i|u|ü|a|e|da|de|dan|den|lar|ler|ları|leri)?' + E + '|commit|merge|branch|dal(?:ı|a|da)' + E + '|push' + E + ')', 3),
    w('(?:(?<!(?:kapı|posta|indirim|alan|güvenlik|pin|davet|kupon|kapi|guvenlik) )kod(?:u|unu|da|a|lar)?|fonksiyon|typescript|javascript|python|derle|hata ayıkla|bug(?:ı|u|lar|ları)?' + E + '|test(?:leri)? çalıştır|birim test|npm|deploy)', 2.5),
    // Running tests with words between, scripts, SQL and debugging a connection: "test paketini çalıştır", "script yaz", "hatasını ayıkla".
    w('test\\p{L}* (?:\\p{L}+ ){0,2}çalıştır\\p{L}*|(?:script|betik|betiğ)\\p{L}*|sql' + E + '|hata\\p{L}* ayıkla\\p{L}*|(?:geodatabase|postgis|arcpy|sde)' + E, 3),
    w('(?:localhost|sunucuyu başlat|terminal|komutu çalıştır)', 2.5),
    // A software symptom: a system that fails ("sunucu 502 veriyor", "build kırıldı", "admin paneli yavaş açılıyor").
    situation(B + '(?:sunucu|server|site|sitemiz|uygulama|app|api|backend|frontend|panel|admin paneli|build|ci|deploy|veritaban|giriş sayfa|login)\\p{L}*.{0,40}' + B + '(?:çök|donuyor|dondu|hata ver|hata alıyor|açılmıyor|yavaş|beyaz ekran|bozuk|kırıl|kırmızı|düzgün görünmüyor|görünmüyor|çalışmıyor|timeout|[45]\\d\\d|giremiyor|patlıyor)', 3.5),
    w('[45]\\d\\d (?:veriyor|dönüyor|hatası|alıyor)\\p{L}*', 3.5),
    w('(?:typeerror|referenceerror|syntaxerror|nullpointer|stack ?trace|exception|traceback)', 3.5),
    // Technical vocabulary: a request that names the stack is development work, even when it says "analiz et".
    w('(?:regex|docker|kotlin|react|cors|api' + E + '|vitest|jest|typescript|node\\.?js|sqlite|postgre(?:sql)?|migration|oauth|websocket|redis|rate limiter|heap|bileşen(?:i)?|endpoint|keepalive|bellek sızıntısı|index' + E + '|ci' + E + '|foreground service|token bucket|sorgu(?:su|sunu|yu|lar\\p{L}*)?' + E + '|render(?:da|daki|a|ın|in)?' + E + '|açılış süresi|soğuk başlangıç|cold start|modül\\p{L}*|refactor\\p{L}*|kod taban\\p{L}*)', 3.5)
  ],
  memory: [
    // Concept: keeping something in mind or somewhere ("aklında dursun", "bi kenara yaz", "bir yerde tut").
    w('(?:akl|kafan)\\p{L}* (?:tut|dur|kal|ol)\\p{L}*', 3),
    w('(?:bir|bi) (?:yer|kenar)\\p{L}* (?:\\p{L}+ ){0,2}(?:yaz|geçir|kaydet|tut|not)\\p{L}*', 3),
    w('not\\p{L}* (?:ekle|yaz|al(?![ıi]r(?:[ıi]m|[ıi]z)|mak|ma))\\p{L}*', 3),
    // Asking what Hafize keeps, and a fact handed over with "bil": "hakkımda neler biliyorsun", "adı Kemal, bunu bil".
    w('(?:hakkımda (?:ne|neler|neyi) (?:biliyorsun|hatırlıyorsun|kaydettin)|bildiklerin\\p{L}*|kayıtlı bilgi\\p{L}*|notlarım\\p{L}*|daha önce (?:sana )?(?:ne )?(?:anlatmıştım|söylemiştim|konuşmuştuk)|olduğunu bil(?:in)?' + E + '|bunu bil(?:in)?' + E + ')', 3.5),
    w('(?:hakkımda|benimle ilgili)\\p{L}* .{0,30}(?:biliyorsun|hatırlıyorsun|not\\p{L}*|kayıt\\p{L}*)|ne biliyorsun .{0,12}hakkımda|unutmaman gereken|(?:bilgi|bunu|şunu|not)\\p{L}* (?:\\p{L}+ ){0,4}sakla\\p{L}*|not\\p{L}* sil\\p{L}*|belleğ\\p{L}*|sana (?:ne )?(?:söylemiştim|anlatmıştım)', 3.5),
    w('(?:hafıza|memory)\\p{L}*', 2.5),
    w('(?:hatırla' + E + '|hatırlıyor musun|aklında tut|unutma' + E + '|not al(?![ıi]r(?:[ıi]m|[ıi]z)|mak|ma)|kaydet|hafızan(?:a|da|dan)|hafızaya)', 3),
    w('(?:unut' + E + '|sil bunu hafızandan|hafızandan sil)', 3),
    w('(?:bir yere yaz|not et|aklımda kalmaz|aklında olsun|aklımda olsun)', 3),
    // A fact handed over for later: "bunu bilmen iyi olur", "ileride lazım olur", "bir köşede dursun".
    w('bil(?:men|meni|mende|meniz|in)\\p{L}* (?:iyi olur|lazım|gerek|fayda|faydalı|önemli)', 3.5),
    w('(?:ileride |sonra )?lazım olur(?! m[ıiuü])|işine yarar(?! m[ıiuü])|(?:bir )?köşe\\p{L}* (?:dursun|kalsın|yaz)', 3.5)
  ],
  schedule: [
    // Concept: a nudge before or at a time ("yarım saat önce uyar", "aklıma getir", "unutursam söyle").
    w('(?:beni )?uyar(?:ır|sın|ırsın|ır mısın|abilir)?' + E, 2.5),
    w('(?:aklıma getir|aklıma gelsin|unutursam|unutabilirim|hatırlatıcı)', 3),
    w('(?:hatırlat|hatırlatıcı|hatırlatma)', 3.5),
    w('(?:her (?:gün|sabah|akşam|gece|hafta|ay|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar)|haftada bir|günde bir)', 2.5),
    w('(?:zamanla|planla|takvim(?:e|ime) ekle|randevu)', 2),
    w('takvim\\p{L}* .{0,40}ekle\\p{L}*', 3),
    // Indirect asks for a nudge at a time: "bir dürt beni", "unutmayayım", "kaçırmamam lazım".
    w('(?:dürt|unutmayayım|unutmamalıyım|kaçırmamam|kaçırmayayım|önce haber ver|haber ver)', 3),
    // Fear of missing something at a time: "son ödeme günü 20si, kaçırırsam", "işten çıkmayı unuturum".
    situation('^' + TIMED + '.*' + B + '(?:kaçır(?:mak istemiyorum|ırsam|mayayım|mamam|abilirim)|unut(?:urum|abilirim|ursam|mayayım|uyorum)|atla(?:mayayım|rım|ıyorum|madan)|aksat(?:ıyorum|mayayım|madan)|aklımdan çık(?:masın|abilir|ar))' + E, 3),
    situation('^' + TIMED + '.*' + B + '(?:geçen sefer|her seferinde|hep|yine) (?:\\p{L}+ )?unuttum' + E, 3),
    w('(?:son (?:gün|ödeme)\\p{L}*|ödeme (?:günü|tarihi)|vade (?:günü|tarihi))', 1.5),
    w('(?:yarın|sonra|haftaya|akşam) tekrar (?:sor|hatırlat|söyle)\\p{L}*', 3.5)
  ],
  device: [
    // Concept: waking up ("6'da kalkmam lazım", "uyuyakalırsam", "beni 7 gibi kaldır") and screen comfort.
    w('(?:beni .{0,12}kaldır|kaldır.{0,4} beni|uyuyakal\\p{L}*|kalkmam (?:lazım|gerek)|erken kalk\\p{L}*)', 3.5),
    w('ekran\\p{L}* .{0,24}(?:göz|yak|parlak|kıs|karart|aydınlat|yorul)\\p{L}*', 3.5),
    w('(?:uyandır|kaldır beni|ekran(?:ı)? (?:çok )?parlak|telefon (?:et|aç)|alarm|zamanlayıcı|geri sayım|kronometre|el feneri|fener(?:i)?|bluetooth|wi-?fi|parlaklı[kğ]|ses(?:i|ini)? .{0,15}(?:aç|kıs|yükselt|azalt|artır))', 3.5),
    w('(?:ara(?! sıra)' + E + '|arar mısın|telefon et|sms|mesaj (?:gönder|at|yolla))', 1.5),
    w('(?:uygulama(?:yı|sını)? aç|whatsapp(?:ı)? aç|kamera(?:yı)? aç|spotify(?:ı)? aç)', 3),
    // Discomfort the phone can fix and fear of oversleeping: "telefon gözümü alıyor", "uyanamazsam".
    w('(?:uyanamaz|uyanamam|uyanmazsam|gözümü açama|kalkamaz|kalkamam)\\p{L}*', 3.5),
    w('(?:ekran|telefon)\\p{L}* .{0,30}(?:parlak|karanlık|loş|göz\\p{L}* al|okuyamıyorum|seçemiyorum|göremiyorum)\\p{L}*|(?:okuyamıyorum|seçemiyorum|göremiyorum).{0,24}(?:karanlık|loş|parlak)', 3.5),
    w('ses\\p{L}* (?:çok )?(?:yüksek|düşük|az geliyor)', 3),
    w('(?:şarkı|müzi[kğ])\\p{L}* .{0,20}(?:aç|çal)\\p{L}*|spotify\\p{L}*', 3),
    // Phone settings and media controls: "titreşime al", "uçak modu", "ekranı kilitle", "sonraki parçaya geç".
    w('(?:titreşim\\p{L}*|sessiz(?:e)? al\\p{L}*|uçak mod\\p{L}*|rahatsız etme\\p{L}*|ekran\\p{L}* kilitle\\p{L}*|fotoğraf çek\\p{L}*|selfie|hoparlör\\p{L}*|sayaç\\p{L}*|ses\\p{L}* (?:tamamen )?kapat\\p{L}*|(?:şarkı|parça|müzi[kğ])\\p{L}* (?:değiştir|geç|durdur|tekrarla|atla)\\p{L}*|(?:sonraki|önceki|bir sonraki) (?:şarkı|parça)\\p{L}*)', 3.5),
    // Calling someone close: "abimi arayabilir misin", "eşimi arasana".
    w('\\p{L}+[mn](?:ı|i|u|ü) (?:ara(?:yabilir|yıver|sana|yın|r mısın|yalım)\\p{L}*)', 3)
  ],
  browse: [
    w('(?:https?://|www\\.)', 4),
    w('(?:[a-z0-9-]+\\.(?:com\\.tr|com|org|net|gov\\.tr|edu\\.tr|io)(?:\\p{L}{1,4})?' + E + ')', 2.5),
    w('(?:siteye|sitesine|sayfaya|sayfasına|web sitesi|siteyi|sayfayı|sitesini|sayfasını) ?(?:gir|git|aç|bak)?', 2),
    w('(?:tıkla|formu doldur|butona bas|giriş yap)', 1.5),
    w('(?:aşağı|yukarı)? ?kaydır\\p{L}*|en (?:altına|alta|üstüne|üste|başına) (?:in|çık|git)\\p{L}*|(?:ilk|ikinci|üçüncü|dördüncü|son|\\d\\.?) sonuc\\p{L}* (?:aç|tıkla|gir)\\p{L}*|sekme\\p{L}*|hangi sayfa\\p{L}*|(?:bu|şu|açık|mevcut) (?:sayfa|site)\\p{L}*|(?:google|youtube|wikipedia|vikipedi|chatgpt|twitter|facebook|linkedin|amazon|trendyol|hepsiburada|sahibinden)\\p{L}* (?:aç|git|gir)\\p{L}*', 3.5),
    w('(?:(?:sayfasını|sitesini|adresini|linki|bağlantıyı) (?:aç|ziyaret et|görüntüle)|(?:sekme|sekmeyi|sekmede|sekmeleri|sekmelerde) (?:aç|göster|değiştir|kapat)|tarayıcı(?:da|nda|mda) (?:\\S+ ){0,3}(?:aç|göster|gir)\\p{L}*)', 4),
    // A field on the page in front of the owner: "açık olan sayfadaki adres alanını doldur".
    w('(?:sayfa|site|form)\\p{L}* .{0,30}(?:alan|kutu|kutucu[kğ])\\p{L}* .{0,12}(?:doldur|yaz|seç|işaretle)\\p{L}*', 3.5),
    // Moving around the page: "sayfanın sonuna git", "ileri git", a bare "geri dön".
    w('sayfa\\p{L}* (?:sonuna|başına|altına|üstüne|en altına|en üstüne) (?:git|in|çık)\\p{L}*|(?:bir sayfa )?(?:geri|ileri) git' + E, 3.5),
    situation('^(?:geri|ileri) (?:git|dön)$|^(?:aşağı|yukarı) (?:in|çık)$', 3.5),
    w('sayfa\\p{L}* .{0,20}kopyala\\p{L}*', 3.5)
  ],
  email: [
    w('(?:gmail|e[- ]?posta\\p{L}*|mail\\p{L}*|gelen kutu|postalar)', 3.5),
    // A document someone was to send: "bankadan ekstre gelmiş olmalı", "takip numarasını yollayacaktı".
    w('(?:ekstre|takip numara|teklif|sözleşme|dekont|belge)\\p{L}* .{0,40}(?:yolla|gönder|gel|at)\\p{L}*|(?:ekstre|dekont)\\p{L}*', 3)
  ],
  weather: [
    // Concept: how the weather will feel or allow ("üşür müyüm", "ayaz", "denize girilir mi", "piknik iptal mi").
    w('(?:üşü|terle|ayaz|zemheri|buzlan)\\p{L}*', 3.5),
    w('yağmur\\p{L}*', 3),
    w('denize gir\\p{L}*', 3),
    // A weather state asked about, in either order: "soğuk olur mu", "olur mu karla", "donar mıyız".
    situation(B + '(?:soğuk|sıcak|serin|ılık|bunaltıcı|fırtına|dalga|dalgalı|sis(?!tem)|sisli|bulutlu|güneşli|karla|karlı|don(?:ar|arız)|ıslan|serinle|ısın)\\p{L}*' + '(?=.{0,30}' + ASKED + ')', 3.5),
    situation(B + '(?:olur mu|olacak mı)' + '.{0,20}' + B + '(?:karla|karlı|yağmurla|soğuk|sıcak|fırtına)', 3.5),
    // An outdoor plan asked about: "dışarı assam kurur mu", "balkonda oturulur mu".
    situation(B + '(?:dışarı|dışarıda|balkon|bahçe|açık ?hava)\\p{L}*.{0,30}' + B + '\\p{L}+(?:ur|ür|ır|ir|ar|er|ulur|ilir|ınır|inir) m[ıiuü]' + E, 3),
    // What to wear for the weather: "ince mi kalın mı giydireyim".
    w('(?:ince|kalın|kısa kollu|uzun kollu|şort|tişört|sandalet)\\p{L}* .{0,24}giy\\p{L}*', 3),
    w('(?:piknik|kamp|yürüyüş|gezi|mangal|bisiklet|koşu)\\p{L}* .{0,40}(?:iptal|ertele|olur mu|uygun mu|yapılır mı)', 3),
    w('(?:hava durumu|hava nasıl|havalar nasıl|yağmur (?:yağ|var mı|bekleniyor)|kar yağ|(?:bugün|yarın|bu akşam|bu gece|hafta ?sonu|bu hafta) .{0,40}kar var mı|uv indeks\\p{L}*|kaç derece|sıcaklık|nem oranı|rüzgar|yağış|şemsiye|buz tut|don olur|kar yağar)', 4),
    situation('^(?:bugün|yarın|bu akşam|bu gece|hafta ?sonu|sabah|akşam)\\p{L}* (?:\\p{L}+ )?(?:hava|kar|yağmur|sıcaklık)\\p{L}*$', 4),
    w('(?:mont|ceket|kaban|şemsiye|kazak)(?:ımı|ı|ını)? .{0,12}(?:al|giy)', 3),
    // Sky and sun: "sağanak bekleniyor mu", "hava açacak mı", "güneş kaçta batıyor", "kışlık giysi gerekir mi".
    w('(?:sağanak|dolu (?:yağ|ihtimal)\\p{L}*|hava\\p{L}* (?:bugün |yarın |bu akşam )?(?:kapalı|açacak|açar|bozacak|bozar|güzel mi)|gün (?:batımı|doğumu) (?:kaçta|ne zaman|saat)\\p{L}*|güneş\\p{L}* (?:kaçta|ne zaman) (?:bat|doğ)\\p{L}*|(?:kışlık|yazlık) (?:giysi|kıyafet|elbise|mont)\\p{L}*|hava tahmin\\p{L}*|tahmin\\p{L}* .{0,20}(?:yarın|bugün|hafta)\\p{L}*|hava\\p{L}* (?:\\p{L}+ )?(?:soğu|ısın)(?:r|yacak|ur)\\p{L}*|güneş kremi|kar tatili)', 4)
  ],
  research: [
    // Concept: prices, markets and which of two is better.
    w('(?:dolar|euro|avro|sterlin|altın|bitcoin|kripto|borsa|bist)\\p{L}*', 2.5),
    w('(?:fiyat|ücret)\\p{L}*|ne kadar tutuyor|ne tutar|kaç para', 2.5),
    // Choosing something to buy or book, price changes and open places.
    situation(B + '(?:almam|alacağım|almak istiyorum|bulmam|bakıyorum|arıyorum)\\p{L}*.{0,40}' + B + '(?:hangi|ne önerirsin|uygun|ucuz|marka|model|firma|şirket)|' + B + '(?:uygun|ucuz)\\p{L}* .{0,30}(?:bulmam|almam|bakıyorum|arıyorum)', 3),
    w('(?:zam|indirim|kampanya)\\p{L}*.{0,24}' + ASKED, 3),
    w('(?:açık|nöbetçi) (?:eczane|market|restoran|kafe|benzinlik)\\p{L}*|(?:eczane|market|restoran|kafe|benzinlik)\\p{L}* .{0,20}açık', 3),
    w('hangi(?:si)? .{0,24}daha (?:iyi|uygun|ucuz|mantıklı|hızlı)', 3),
    // Tickets, matches, films and nearby places: "uçak bileti ara", "maç sonucu", "sinemada ne var", "en yakın eczane".
    // Live facts about the city and what is new: traffic, timetables, ratings, the agenda, new openings.
    w('(?:trafi[kğ]\\p{L}*|en çok (?:izlenen|satan|dinlenen|okunan)|(?:otobüs|tren|uçak|vapur|metro|feribot)\\p{L}* saat\\p{L}*|puan\\p{L}* (?:kaç|ne)|gündem\\p{L}*|yeni (?:çıkan|açılan)|en ucuz)', 3),
    // A match, a film or a concert alone is a weak sign: "maç var, başlamadan haber ver" is a reminder.
    w('(?:maç|skor|puan durumu|sinema|vizyon|konser)\\p{L}*', 1.4),
    w('(?:bilet|otel|uçuş|kiralık|ilan)\\p{L}* .{0,30}(?:ara|bul|bak)\\p{L}*|son dakika|piyasa\\p{L}*|deprem oldu|etkinlikler\\p{L}*|hafta ?sonu etkinlik\\p{L}*|son çıkan|yorumlar\\p{L}*|litresi|en yakın (?:eczane|market|benzinlik|hastane|atm|restoran|kafe)\\p{L}*|açık olan (?:eczane|market|restoran|kafe|benzinlik)\\p{L}*', 3.5),
    // Searching the web is research, not a phone call ("internette ara").
    // The topic can run several words between the place and the verb: "webde Ankara tiyatro programını ara".
    w('(?:internet\\p{L}*|web\\p{L}*|google\\p{L}*|netten|nette) (?:\\S+ ){0,6}ara(?! sıra)(?:r mısın|yabilir misin|yın|' + E + ')', 3.5),
    w('(?:araştır|araştırma|derinlemesine|kaynak(?:larıyla|lı|ları|lar)|rapor hazırla|karşılaştır|literatür|analiz et)', 3),
    w('(?:son (?:gelişmeler|haberler|durum)|güncel|bugünkü|haberler|en yeni)', 2),
    w('(?:fiyatı ne kadar|kaç para|kur(?:u)? ne|ne alemde|kaç (?:lira|tl|dolar|euro)|(?:dolar|euro|altın|borsa)' + E + ')', 2.5)
  ]
};

const CHAT = new RegExp(B + '(?:merhaba|selam|selamlar|günaydın|iyi geceler|iyi akşamlar|nasılsın|naber|teşekkür|teşekkürler|sağ ol|sağol|eyvallah|harika|süper|tamam|peki|görüşürüz|hoşça kal|kolay gelsin|nasıl gidiyor|nasıl geçti|iyiyim|ne güzel|ne yapıyorsun|dertleş\\p{L}*)' + E, 'u');
const QUESTION = new RegExp(B + '(?:fikir lazım|öner(?:ir misin|i)|tavsiye|ne|nedir|neden|niçin|nasıl|kaç|kim|kimdir|hangi|hangisi|hangileri|neyden|neler|nelerdir|ne demek|kaçtır|nerede|nereye|neydi|niye|ne zaman|mı|mi|mu|mü|mısın|misin|musun|müsün)' + E + '|\\?\\s*$', 'u');

const FOLD: Readonly<Record<string, string>> = { 'ı': 'i', 'ş': 's', 'ğ': 'g', 'ç': 'c', 'ö': 'o', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
/** Turkish letters without their marks, so "hatirlat" and "hatırlat" match the same rule. */
export function foldTurkish(text: string): string {
  return text.replace(/[ışğçöüâîû]/g, (letter) => FOLD[letter] ?? letter);
}
// Each rule is also kept folded, for messages typed without Turkish letters.
const FOLDED_RULES = Object.fromEntries(Object.entries(RULES).map(([intent, rules]) => [intent, rules.map(([pattern, weight]) => [new RegExp(foldTurkish(pattern.source), pattern.flags), weight] as Rule)])) as unknown as typeof RULES;
const CHAT_FOLDED = new RegExp(foldTurkish(CHAT.source), CHAT.flags);
const QUESTION_FOLDED = new RegExp(foldTurkish(QUESTION.source), QUESTION.flags);
// Doubled letters from fast typing ("havva", "kurr", "unutt") are read once more with every
// run of a letter cut to one, on both the message and the rules, so the two still line up.
const collapse = (text: string) => text.replace(/(\p{L})\1+/gu, '$1');
const COLLAPSED_RULES = Object.fromEntries(Object.entries(FOLDED_RULES).map(([intent, rules]) => [intent, rules.map(([pattern, weight]) => [new RegExp(collapse(pattern.source), pattern.flags), weight] as Rule)])) as unknown as typeof RULES;
// Work on text the person gives (summarise, translate, correct, shorten) needs the model and no tool.
// A bare "çevir" names no text, so it stays a request to clarify.
const TEXT_WORK = new RegExp(B + '(?:özetle|çevir|düzelt|kısalt|gözden geçir|sadeleştir|madde madde|resmi hale|daha resmi|akademik dil|yeniden yaz|daha anlaşılır|redakte|anlatım bozuklu|yazım hata|(?:ingilizce|türkçe|almanca|fransızca)\\p{L}* (?:yap|çevir)|yorumla|öner|mektup|şiir yaz|kısa yaz|dilekçe|açıkla|sade dil)\\p{L}*', 'u');
const TEXT_WORK_FOLDED = new RegExp(foldTurkish(TEXT_WORK.source), TEXT_WORK.flags);
// A sum over numbers the person already gave ("%18 KDV dahil 1180 lira ise") is arithmetic, not a price lookup.
const CALCULATION = new RegExp('(?:yüzde|%) ?\\d+|\\d+ ?(?:lira|tl)\\p{L}* .{0,40}(?:ise|indirimli|zamlı|kdv)|kaç eder|hesapla', 'u');
const LOOKUP = new RegExp(B + '(?:güncel|bugün|şu an|araştır|kaynak|son durum)', 'u');
// Common chat shorthand, expanded before matching.
const SHORTHAND: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<![\p{L}\p{N}])slm(?![\p{L}\p{N}])/gu, 'selam'], [/(?<![\p{L}\p{N}])nbr(?![\p{L}\p{N}])/gu, 'naber'],
  [/(?<![\p{L}\p{N}])(?:tşk|tsk|tsk ederim|tşk ederim)(?![\p{L}\p{N}])/gu, 'teşekkür'], [/(?<![\p{L}\p{N}])bi(?![\p{L}\p{N}])/gu, 'bir'],
  [/(?<![\p{L}\p{N}])(?:misn|msn)(?![\p{L}\p{N}])/gu, 'misin'], [/(?<![\p{L}\p{N}])olcak(?![\p{L}\p{N}])/gu, 'olacak'],
  [/(?<![\p{L}\p{N}])nsl(?![\p{L}\p{N}])/gu, 'nasıl'], [/(?<![\p{L}\p{N}])tmm(?![\p{L}\p{N}])/gu, 'tamam'], [/(?<![\p{L}\p{N}])mrb(?![\p{L}\p{N}])/gu, 'merhaba'], [/(?<![\p{L}\p{N}])nrde(?![\p{L}\p{N}])/gu, 'nerede']
];

/** Every intent with its rule score, highest first. Deterministic and free. */
export function scoreIntents(text: string): ReadonlyArray<{ readonly intent: Intent; readonly score: number }> {
  const value = normalize(text);
  if (!value) return [];
  const folded = foldTurkish(value);
  const collapsed = collapse(folded);
  return (Object.keys(RULES) as Array<keyof typeof RULES>).map((intent) => ({
    intent: intent as Intent,
    score: RULES[intent].reduce((sum, [pattern, weight], index) => sum + (pattern.test(value) || FOLDED_RULES[intent][index][0].test(folded) || COLLAPSED_RULES[intent][index][0].test(collapsed) ? weight : 0), 0)
  })).filter((row) => row.score > 0).sort((a, b) => b.score - a.score || INTENTS.indexOf(a.intent) - INTENTS.indexOf(b.intent));
}

// Fast typing drops or swaps a letter in the word that carries the intent ("yağmr", "sabh", "kutsunda", "nedri").
// A word that is one dropped letter or one swapped pair away from a trigger word is read as that word. Only these
// two kinds of slip are repaired: an added or changed letter too often makes another real Turkish word.
const TRIGGER_WORDS = ['yağmur', 'sabah', 'akşam', 'nedir', 'nasıl', 'hatırlat', 'hatırla', 'kutusu', 'kutusunda', 'derece', 'rüzgar', 'alarm', 'kaydet', 'unutma', 'araştır', 'fiyatı', 'haberler', 'derle', 'kontrol', 'sayfayı', 'kaydır', 'tarayıcı', 'sekmeyi', 'uyandır', 'takvime', 'toplantı', 'mailleri', 'maillerimi', 'e-posta', 'hafızana', 'kaydır', 'hava durumu', 'şemsiye', 'sıcaklık', 'yarın', 'bugün', 'göster', 'özetle', 'çevir', 'düzelt'].filter((word) => !word.includes(' '));
const TRIGGER_SET = new Set(TRIGGER_WORDS.map(foldTurkish));
// Real words one slip away from a trigger word: never repaired ("hatıra" is not "hatırla").
const REAL_WORDS = new Set(['hatira', 'saba', 'resmi', 'kutsu', 'yari', 'akam']);
function oneSlipFrom(token: string, word: string): boolean {
  if (token.length === word.length - 1) {
    for (let i = 0; i < word.length; i++) if (word.slice(0, i) + word.slice(i + 1) === token) return true;
    return false;
  }
  if (token.length !== word.length) return false;
  for (let i = 0; i < word.length - 1; i++) if (word[i] !== token[i]) return word[i] === token[i + 1] && word[i + 1] === token[i] && word.slice(i + 2) === token.slice(i + 2);
  return false;
}
function repairSlips(value: string): string {
  return value.replace(/\p{L}{4,}/gu, (token) => {
    const folded = foldTurkish(token);
    if (TRIGGER_SET.has(folded) || REAL_WORDS.has(folded)) return token;
    const word = TRIGGER_WORDS.find((candidate) => candidate.length >= 5 && oneSlipFrom(folded, foldTurkish(candidate)));
    return word ?? token;
  });
}

function normalize(text: string): string {
  let value = String(text ?? '').normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[’'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1200);
  for (const [pattern, replacement] of SHORTHAND) value = value.replace(pattern, replacement);
  // A case ending typed apart when the apostrophe is left out ("google ı aç", "chatgpt yi") joins its word again.
  value = value.replace(/(\p{L}) (y?[ıiuü])(?=\s|$)/gu, '$1$2');
  return repairSlips(value);
}

export function classifyIntent(text: string): IntentGuess {
  const value = normalize(text);
  if (!value) return { intent: 'chat', confidence: 0 };
  const folded = foldTurkish(value);
  const scores = scoreIntents(value);
  const top = scores[0], second = scores[1];
  if (top?.intent === 'research' && CALCULATION.test(value) && !LOOKUP.test(value)) return { intent: 'question', confidence: 0.6 };
  if (top) {
    const confidence = Math.min(0.95, top.score / (top.score + (second?.score ?? 0) + 1));
    return { intent: top.intent, confidence: Math.round(confidence * 100) / 100 };
  }
  const words = value.split(' ').length;
  if ((CHAT.test(value) || CHAT_FOLDED.test(folded)) && words <= 6) return { intent: 'chat', confidence: 0.8 };
  if (QUESTION.test(value) || QUESTION_FOLDED.test(folded) || (words > 1 && (TEXT_WORK.test(value) || TEXT_WORK_FOLDED.test(folded)))) return { intent: 'question', confidence: 0.6 };
  return { intent: 'chat', confidence: words <= 4 ? 0.5 : 0.3 };
}

const FAMILIES: Readonly<Partial<Record<Intent, RegExp>>> = {
  image: /^(?:image_generate|diagram_render|vision_analyze)$/,
  develop: /^(?:github_[a-z_]+|git_run|code_run|test_run|test_read_result|shell_run|localhost_[a-z]+|workspace_[a-z]+|fs_read|project_health)$/,
  memory: /^memory_[a-z]+$/,
  browse: /^web_page_[a-z]+$/,
  email: /^gmail_[a-z]+$/,
  weather: /^weather_forecast$/,
  research: /^(?:research_run|web_search|web_page_read|web_page_render)$/
};

/** Compares the guess with the tools the turn used. Intents served outside the tool loop are not judged. */
export function intentAgreement(intent: Intent, toolsUsed: readonly string[]): IntentAgreement {
  const used = toolsUsed.filter((name) => typeof name === 'string' && name);
  if (intent === 'chat') return used.length ? 'other_tools' : 'agree';
  const family = FAMILIES[intent];
  if (!family) return 'not_applicable';
  if (!used.length) return 'no_tools';
  return used.some((name) => family.test(name)) ? 'agree' : 'other_tools';
}
