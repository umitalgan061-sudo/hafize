// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {classifyIntent,intentAgreement,INTENTS,type Intent} from './intent-classifier.ts';

// Labelled Turkish requests: the offline measurement of the classifier. Written to look like real
// messages, including ones that sit near another intent (hatırla / hatırlat, site / araştır).
const LABELLED:ReadonlyArray<readonly [string,Intent]>=[
  ['Bana gün batımında bir deniz feneri resmi çiz','image'],
  ['Hafize için yeni bir logo tasarla','image'],
  ['Kedimin karikatür görselini oluşturur musun','image'],
  ['Sipariş sürecinin akış şemasını çiz','image'],
  ['Doğum günü için renkli bir afiş hazırla','image'],
  ['Telefonuma uygun bir duvar kağıdı üret','image'],
  ['Kullanıcı kayıt adımları için bir diyagram yap','image'],
  ['Uzayda yüzen bir astronot görseli istiyorum','image'],
  ['hafize deposunda README dosyasını güncelle','develop'],
  ['GitHub’da açık pull request’leri listele','develop'],
  ['Bu TypeScript fonksiyonundaki hatayı bul','develop'],
  ['Testleri çalıştır ve sonucu söyle','develop'],
  ['main dalına merge edilmiş son commit hangisi','develop'],
  ['Python ile CSV okuyan bir kod yaz','develop'],
  ['localhost üzerinde sunucuyu başlat','develop'],
  ['Retake reposunda yeni bir branch aç','develop'],
  ['npm paketlerini güncelleyip derle','develop'],
  ['Bu bug neden oluyor, kodu incele','develop'],
  ['Annemin doğum gününün 3 Mart olduğunu hatırla','memory'],
  ['Kahveyi şekersiz içtiğimi unutma','memory'],
  ['Bunu hafızana kaydet: ofis kodu kat 4','memory'],
  ['Eski adresimi unut','memory'],
  ['Geçen hafta sana söylediğim kitabı hatırlıyor musun','memory'],
  ['Bunu not al, pazartesi toplantı var','memory'],
  ['Hafızandan eski telefon numaramı sil','memory'],
  ['Aklında tut, en sevdiğim renk yeşil','memory'],
  ['Yarın saat 9’da bana ilacımı hatırlat','schedule'],
  ['Her sabah 8’de günlük özet gönder','schedule'],
  ['Cuma günü faturayı ödemeyi hatırlatır mısın','schedule'],
  ['Her pazartesi haftalık plan hazırla','schedule'],
  ['Takvime diş hekimi randevusu ekle','schedule'],
  ['Akşam 7’de spora gitmem için hatırlatma kur','schedule'],
  ['Haftada bir yedek durumunu kontrol etmeyi planla','schedule'],
  ['Günde bir kez su içmemi hatırlat','schedule'],
  ['Sabah 6.30’a alarm kur','device'],
  ['10 dakikalık zamanlayıcı başlat','device'],
  ['Feneri aç','device'],
  ['Annemi ara','device'],
  ['Ahmet’e mesaj gönder: geç kalacağım','device'],
  ['Spotify’ı aç','device'],
  ['Bluetooth’u kapat','device'],
  ['Sesi biraz kıs','device'],
  ['Ekran parlaklığını azalt','device'],
  ['Kamerayı aç','device'],
  ['https://example.com adresini aç ve başlığı oku','browse'],
  ['sahibinden.com sitesine gir ve ilanlara bak','browse'],
  ['Bu sayfadaki formu doldur','browse'],
  ['Belediyenin web sitesine git','browse'],
  ['www.tcmb.gov.tr sayfasını aç','browse'],
  ['Siteye giriş yap butonuna tıkla','browse'],
  ['trendyol.com üzerinde sepet sayfasını aç','browse'],
  ['Bu linki aç: https://hafize.ai/docs','browse'],
  ['Gelen kutumda okunmamış e-postalar var mı','email'],
  ['Gmail’deki son mailleri özetle','email'],
  ['Banka’dan gelen maili bul','email'],
  ['Dünkü e-postaları listele','email'],
  ['Mailimi kontrol et','email'],
  ['Postalar arasında fatura var mı','email'],
  ['İstanbul’da yarın hava durumu nasıl','weather'],
  ['Bu akşam yağmur yağacak mı','weather'],
  ['Ankara’da şu an kaç derece','weather'],
  ['Hafta sonu hava nasıl olacak','weather'],
  ['İzmir’de rüzgar sert mi','weather'],
  ['Yarın kar yağar mı','weather'],
  ['Elektrikli araç bataryaları hakkında derinlemesine araştırma yap','research'],
  ['Yapay zekâ düzenlemelerindeki son gelişmeler neler','research'],
  ['İki telefonu kaynaklarıyla karşılaştır','research'],
  ['Türkiye enflasyonu hakkında güncel bir rapor hazırla','research'],
  ['Kuantum bilgisayarlar üzerine literatür taraması yap','research'],
  ['Bugünkü önemli haberler neler','research'],
  ['Dolar kuru ne kadar oldu güncel','research'],
  ['NVIDIA’nın yeni modellerini araştır','research'],
  ['Bu iki makaleyi analiz et ve karşılaştır','research'],
  ['Altının gram fiyatı ne kadar','research'],
  ['Fotosentez nedir','question'],
  ['Osmanlı Devleti ne zaman kuruldu','question'],
  ['Pi sayısı kaç basamaklıdır','question'],
  ['Neden gökyüzü mavi görünür','question'],
  ['Türkiye’nin başkenti neresi?','question'],
  ['Mitokondri hangi hücrelerde bulunur','question'],
  ['Bir yumurta kaç dakikada haşlanır','question'],
  ['Einstein kimdir','question'],
  ['Sence bu plan mantıklı mı','question'],
  ['İngilizce present perfect nasıl kullanılır','question'],
  ['Merhaba','chat'],
  ['Günaydın Hafize','chat'],
  ['Teşekkürler, çok işime yaradı','chat'],
  ['Nasılsın bugün','chat'],
  ['Tamam, anladım','chat'],
  ['İyi geceler','chat'],
  ['Süper olmuş','chat'],
  ['Görüşürüz','chat'],
  ['Kolay gelsin','chat'],
  ['Sağ ol','chat']
];

// Historical holdout from the first classifier release (29/32 on the first run).
// Three known misses were subsequently addressed; this set is now a regression set,
// not independent evidence of generalization for the revised rules.
const HELD_OUT:ReadonlyArray<readonly [string,Intent]>=[
['Bir orman manzarası resmi yapar mısın','image'],['Instagram için kapak görseli lazım','image'],['Proje mimarisi için bir şema çiz','image'],
['Hafize reposundaki son PR neden kırmızı','develop'],['Bu JavaScript kodunu sadeleştir','develop'],['Birim testleri ekle ve çalıştır','develop'],
['Kızımın okulunun adı Atatürk İlkokulu, bunu hatırla','memory'],['Benim hakkımda neleri hafızana kaydettin','memory'],['Vegan olduğumu unutma','memory'],
['Ayın 1’inde kira ödemeyi hatırlat','schedule'],['Her akşam 10’da günü değerlendirelim','schedule'],['Toplantıdan 15 dakika önce hatırlatma yap','schedule'],
['Yarın 7’ye alarm kurar mısın','device'],['Babamı arar mısın','device'],['WhatsApp’ı aç','device'],
['github.com/umitalgan061-sudo sayfasını aç','browse'],['Bu siteye girip fiyatları bak','browse'],['Ekşi Sözlük sayfasını aç','browse'],
['Patronumdan mail geldi mi','email'],['Son üç e-postamı oku','email'],['Gelen kutusunu temizlemem lazım, önemli olanları göster','email'],
['Bursa’da bugün yağmur var mı','weather'],['Yarın sabah sıcaklık kaç olacak','weather'],
['Güneş panellerinin verimini kaynaklarıyla araştır','research'],['Bitcoin’in güncel fiyatı ne','research'],['Seçim anketlerindeki son durum ne','research'],
['Kara delikler nasıl oluşur','question'],['Ay’ın Dünya’ya uzaklığı kaç kilometre','question'],['Hangi vitaminler suda çözünür','question'],
['Selam, naber','chat'],['Eyvallah','chat'],['Harika, devam edelim','chat']];

describe('intent classifier',()=>{
  it('labels the Turkish examples with high accuracy in every intent',()=>{
    const misses:string[]=[];const perIntent=new Map<Intent,{n:number;ok:number}>();
    for(const [text,want] of LABELLED){const got=classifyIntent(text).intent;const row=perIntent.get(want)??{n:0,ok:0};row.n++;if(got===want)row.ok++;else misses.push(`${want} → ${got}: ${text}`);perIntent.set(want,row);}
    const accuracy=(LABELLED.length-misses.length)/LABELLED.length;
    // Every intent is covered, and none falls below 75 % on its own.
    expect([...perIntent.keys()].sort()).toEqual([...INTENTS].sort());
    for(const [intent,row] of perIntent)expect(row.ok/row.n,intent+' '+misses.join(' | ')).toBeGreaterThanOrEqual(0.75);
    expect(accuracy,misses.join('\n')).toBeGreaterThanOrEqual(0.92);
  });
  it('stays above 85 % on the historical holdout regression set',()=>{
    const ok=HELD_OUT.filter(([text,want])=>classifyIntent(text).intent===want).length;
    expect(ok/HELD_OUT.length).toBeGreaterThanOrEqual(0.85);
  });
  it('distinguishes explicit browser navigation from repository development',()=>{
    const examples:ReadonlyArray<readonly [string,Intent]>=[
      ['github.com/umitalgan061-sudo sayfasını aç','browse'],
      ['Ekşi Sözlük sayfasını aç','browse'],
      ['Eskişehirde en ucuz otelleri bulup yan yana sekmelerde aç','browse'],
      ['Yeni sekme aç','browse'],
      ['Bağlantıyı tarayıcıda aç','browse'],
      ['GitHub’da açık pull request’leri listele','develop'],
      ['Hafize reposundaki son PR neden kırmızı','develop'],
      ['Kamerayı aç','device']
    ];
    for(const [text,want] of examples)expect(classifyIntent(text).intent,text).toBe(want);
  });
  it('recognizes precipitation questions without treating business profit as weather',()=>{
    expect(classifyIntent('Bursa’da bugün yağmur var mı').intent).toBe('weather');
    expect(classifyIntent('Yarın kar var mı').intent).toBe('weather');
    expect(classifyIntent('Yağmur bekleniyor mu').intent).toBe('weather');
    expect(classifyIntent('Bu işte kar var mı').intent).not.toBe('weather');
  });
  it('keeps hatırla (remember) and hatırlat (remind) apart',()=>{
    expect(classifyIntent('Bunu hatırla').intent).toBe('memory');
    expect(classifyIntent('Bunu bana yarın hatırlat').intent).toBe('schedule');
  });
  it('gives a bounded confidence and handles empty text',()=>{
    for(const [text] of LABELLED){const {confidence}=classifyIntent(text);expect(confidence).toBeGreaterThanOrEqual(0);expect(confidence).toBeLessThanOrEqual(0.95);}
    expect(classifyIntent('')).toEqual({intent:'chat',confidence:0});
  });
  it('judges agreement only from the tools the turn used',()=>{
    expect(intentAgreement('research',['web_search','research_run'])).toBe('agree');
    expect(intentAgreement('research',[])).toBe('no_tools');
    expect(intentAgreement('develop',['memory_save'])).toBe('other_tools');
    expect(intentAgreement('chat',[])).toBe('agree');
    expect(intentAgreement('chat',['web_search'])).toBe('other_tools');
    expect(intentAgreement('schedule',['rule_create'])).toBe('not_applicable');
    expect(intentAgreement('question',['web_search'])).toBe('not_applicable');
    expect(intentAgreement('image',['image_generate'])).toBe('agree');
  });
});

describe('intent agreement in the observability summary',()=>{
  it('counts guesses per intent and the share that matched the tools used',async()=>{
    const {createTelemetry}=await import('./telemetry.ts');const {openHafizeDb}=await import('./hafize-db.ts');
    const telemetry=createTelemetry({db:openHafizeDb(':memory:')});
    const turn=(intent:string,agreement:string)=>telemetry.startSpan('agent.turn',{traceId:'t',attributes:{}}).end('ok',{'intent.name':intent,'intent.confidence':0.7,'intent.agreement':agreement});
    turn('research','agree');turn('research','no_tools');turn('research','agree');turn('question','not_applicable');
    const summary=telemetry.summary();
    expect(summary.intents).toEqual([
      {intent:'research',count:3,agree:2,otherTools:0,noTools:1,agreementRate:0.667},
      {intent:'question',count:1,agree:0,otherTools:0,noTools:0,agreementRate:null}
    ]);
  });
});

// New phrasings written for the 19 Aralık fix, not copied from the evaluation pool.
describe('web search, browser fields and "ara sıra"',()=>{
  it.each([
    ['internette Mansur Yavaş açıklamaları hakkında ara','research'],
    ['googleda en yakın nöbetçi eczaneyi ara','research'],
    ['netten Kapadokya balon turu ara','research'],
    ['webde ArcGIS Pro 3.4 yenilikleri ara','research'],
    ['kardeşimi ara','device'],
    ['tarayıcımda haritayı aç','browse'],
    ['tarayıcında sahibinden aç','browse'],
    ['bu sitedeki e-posta kutusuna adresimi yaz','browse'],
    ['formdaki tarih alanını doldur','browse']
  ] as Array<[string,Intent]>)('%s → %s',(text,intent)=>{expect(classifyIntent(text).intent).toBe(intent);});
  it('does not read "ara sıra" as a call or a search',()=>{
    expect(classifyIntent('ara sıra uğrarım').intent).not.toBe('device');
    expect(classifyIntent('net olarak ara sıra gelirim').intent).not.toMatch(/device|research/);
  });
});
