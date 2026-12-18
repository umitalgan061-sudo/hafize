import {describe,it,expect} from 'vitest';
import {parseBrowserPanelCommand} from './browser-panel-command.ts';
describe('local browser panel commands',()=>{
 it.each([
  ['Tarayıcı devir testini başlat',{kind:'exercise'}],
  ['Ben devam edeceğim',{kind:'take'}],
  ['Geri verdim, kaldığın yerden devam et',{kind:'give'}],
  ['İkinci sekmeye geç',{kind:'switch',index:1}],
  ['3. sekmeye geçebilir misin?',{kind:'switch',index:2}],
  ['Lütfen açık sekmeleri listele',{kind:'list'}],
  ['Bütün sekmeleri yan yana göster',{kind:'compare'}],
  ['Tek sekme görünümüne geç',{kind:'single'}],
  ['Aktif sekmeyi kapat',{kind:'closeTab'}],
  ['Bu sayfayı yenile',{kind:'reload'}],
  ['Tarayıcıda geri git',{kind:'back'}],
  ['Tarayıcıda ileri git',{kind:'forward'}],
  ['Hafize tarayıcıyı kapat',{kind:'closePanel'}]
 ])('routes only explicit instructions: %s',(raw,expected)=>expect(parseBrowserPanelCommand(raw)).toEqual(expected));
 it.each(['Kontrolü devral?','kontrolü devralma','“ben devam edeceğim”','ikinci sekmeye geçme','99. sekmeye geç','0 sekmeye geç','Örneğin ikinci sekmeye geç','"tarayıcıyı kapat"','Tarayıcıyı kapat dersem ne olur?','Sekmeleri yan yana aç ve ödeme yap','https://example.com ikinci sekmeye geç','ikinci sekmeye geç\nüçüncü sekmeye geç'])('rejects ambiguous or compound requests: %s',raw=>expect(parseBrowserPanelCommand(raw)).toBeNull());
});
import {parseLiveTabTask} from './browser-panel-command.ts';
describe('live tab task',()=>{
  it('starts only from an explicit “canlı sekmede” request and keeps the user’s words',()=>{
    expect(parseLiveTabTask('Canlı sekmede Ankara için otel ara')).toBe('Canlı sekmede Ankara için otel ara');
    expect(parseLiveTabTask('Hafize, canlı sekmede   şehir alanına Eskişehir yaz')).toBe('Hafize, canlı sekmede şehir alanına Eskişehir yaz');
    expect(parseLiveTabTask('Ankara için otel ara')).toBeNull();
    expect(parseLiveTabTask('canlı sekmede')).toBeNull();
    expect(parseLiveTabTask('canlı sekmede https://ornek.com aç')).toBeNull();
    expect(parseLiveTabTask('canlı sekmede ara\nsonra gönder')).toBeNull();
  });
});
import {parseBrowserIntent,parseLiveTabReply} from './browser-panel-command.ts';
describe('natural-language browser intent',()=>{
 it.each([
  ['Google\'ı aç','site'],['google aç','site'],['Gogle\'ı açar mısın?','site'],['Hafize, Google\'ı aç','site'],['youtbe aç','site'],['GitHub depomu aç','site'],['githuba git','site'],
  ['booking.com\'da Eskişehir otellerine bak','site'],['sahibindende kiralık daire ara','site'],['https://example.com sitesini incele','site'],['trendyolda kulaklık fiyatlarına bak','site'],
  ['Eskişehir\'deki otelleri araştır','web'],['Eskişehirdeki otelleri arastir','web'],['Ankara İstanbul uçak bileti fiyatlarını karşılaştır','web'],['Üç farklı kaynağı internette karşılaştır','web'],['internette ara: en ucuz kulaklık','web'],['Kapadokya tatil fiyatlarına bak','web'],
  ['Bu internet sitesini incele','page'],['Şu sayfanın fiyatlarına bak','page'],['Bu sayfada aşağı kaydır','page'],['Biraz aşağı kaydır','page'],['Bu sayfayı bana anlat','page'],['sayfada ne yazıyor bak','page'],
  ['İkinci sekmeye geç','page'],['ikinci sekmeye gec','page'],['Bu sekmeyi kapat','page'],['önceki sekmeye dön','page'],['Üç farklı kaynağı karşılaştır','web'],['Eskişehir otel fiyatlarını iki sitede karşılaştır','web']
 ])('opens the browser for %s',(raw,scope)=>expect(parseBrowserIntent(raw)?.scope).toBe(scope));
 it.each([
  'Google nedir?','GitHub kimdir','Yapay zekayı araştır','Eskişehir nerede?','Ankara\'nın nüfusu kaç?','Otel nedir?','Bana bir şiir yaz','Python\'da liste nasıl sıralanır?','Booking iyi bir şirket mi?',
  'Bugün hava nasıl?','Kodumu incele','Bu cümleyi incele','Toplantı notlarımı özetle','http://example.com aç','https://a.com ve https://b.com karşılaştır','canlı sekmede\nsil','aç','Google ile Microsoft\'u karşılaştır, hangisi daha büyük?'
 ])('keeps %s in the chat',raw=>expect(parseBrowserIntent(raw)).toBeNull());
 it.each([
  ['Google\'ı aç','https://google.com/'],['githuba git','https://github.com/'],['ChatGPT\'yi tarayıcında aç','https://chatgpt.com/'],['chatgpt yi tarayicinda ac','https://chatgpt.com/'],
  ['YouTube\'u yeni sekmede açar mısın?','https://youtube.com/'],['booking.com sitesini aç','https://booking.com/'],['tarayıcında wikipedia aç','https://wikipedia.org/']
 ])('opens %s directly, with no model step',(raw,open)=>expect(parseBrowserIntent(raw)).toMatchObject({scope:'site',open}));
 it.each(['GitHub depomu aç','trendyolda kulaklık fiyatlarına bak','booking.com\'da Eskişehir otellerine bak','https://example.com sitesini aç','Google\'da Ankara hava durumunu ara'])('leaves %s to the model',raw=>expect(parseBrowserIntent(raw)?.open).toBeUndefined());
 it.each(['en hesaplı oyun monitörlerini araştır','iki kişilik Karadeniz tatil paketlerini karşılaştır','uygun fiyatlı akıllı telefonları araştır'])('sends product research %s to the web',raw=>expect(parseBrowserIntent(raw)?.scope).toBe('web'));
 it.each(['telefonumdaki notları listele','bilgisayarımdaki dosyaları bul','kamera açısını nasıl ayarlarım?'])('keeps %s, a device sentence without a shopping word, in the chat',raw=>expect(parseBrowserIntent(raw)).toBeNull());
 it.each(['sayfadaki başlıkları listele','sitedeki adresi bul','sekmedeki metni özetle'])('reads %s from the open page',raw=>expect(parseBrowserIntent(raw)?.scope).toBe('page'));
 it.each(['clash of clans oyununu tarayıcında aç','Supercell sitesini tarayıcıda açar mısın?'])('sends %s, an unknown site, to the live tab to find it',raw=>expect(parseBrowserIntent(raw)).toEqual({goal:raw,scope:'web'}));
 it('keeps the user\'s own words as the goal',()=>{
  expect(parseBrowserIntent('  Eskişehir\'deki   otelleri araştır ')).toEqual({goal:'Eskişehir\'deki otelleri araştır',scope:'web'});
 });
});
describe('live tab replies',()=>{
 it.each([['Kontrolü bana ver','take'],['kontrol bende','take'],['Devam et','give'],['Hafize devam et','give'],['Kaldığın yerden devam et','give'],['Durdur','stopExercise'],['vazgeç','stopExercise']])('%s',(raw,kind)=>expect(parseLiveTabReply(raw)).toEqual({kind}));
 it.each(['devam et ve sonra mail at','Devam etmeli miyim? Bence evet ama emin değilim','kontrolü ona ver'])('ignores %s',raw=>expect(parseLiveTabReply(raw)).toBeNull());
});
// The owner's own command list for the live tab (Paket 2). Each one either runs as a fixed move,
// goes to the open page, goes to the web, or is a live-tab reply. Model-only work (summary,
// comparison) is routed here; its answer quality needs a real model and is measured separately.
describe('Turkish live-tab command list',()=>{
 it.each([
  ["Google'ı aç.",{scope:'site',open:'https://google.com/'}],
  ['Biraz aşağı kaydır.',{scope:'page'}],
  ['İkinci sonucu aç.',{scope:'page'}],
  ['Bu sayfadaki tabloyu incele.',{scope:'page'}],
  ['Önceki sekmeye dön.',{scope:'page'}],
  ['Üç farklı kaynaktan araştır.',{scope:'web'}],
  ['Bu sayfada ne anlatılıyor?',{scope:'page'}],
  ['Formu doldur ama göndermeden önce bana göster.',{scope:'page'}],
  ['Şu an hangi sayfadayız?',{scope:'page'}],
 ])('%s',(raw,want)=>expect(parseBrowserIntent(raw)).toMatchObject(want));
 it.each([['Çalışmayı durdur.','stopExercise'],['işlemi durdur','stopExercise'],['Kaldığın yerden devam et.','give']])('%s is a live-tab reply',(raw,kind)=>expect(parseLiveTabReply(raw)).toEqual({kind}));
 it.each(['İkinci sonucu açıklar mısın','formül nasıl doldurulur','Hangi sayfa numarasındaydı kitapta?','çalışmayı durdurmalı mıyım'])('keeps %s out of the live tab',raw=>{
  expect(parseBrowserIntent(raw)).toBeNull();
  expect(parseLiveTabReply(raw)).toBeNull();
 });
});
