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
