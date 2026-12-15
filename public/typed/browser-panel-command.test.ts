import {describe,it,expect} from 'vitest';
import {parseBrowserPanelCommand} from './browser-panel-command.ts';
describe('local browser panel commands',()=>{
 it.each([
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
 it.each(['ikinci sekmeye geçme','99. sekmeye geç','0 sekmeye geç','Örneğin ikinci sekmeye geç','"tarayıcıyı kapat"','Tarayıcıyı kapat dersem ne olur?','Sekmeleri yan yana aç ve ödeme yap','https://example.com ikinci sekmeye geç','ikinci sekmeye geç\nüçüncü sekmeye geç'])('rejects ambiguous or compound requests: %s',raw=>expect(parseBrowserPanelCommand(raw)).toBeNull());
});
