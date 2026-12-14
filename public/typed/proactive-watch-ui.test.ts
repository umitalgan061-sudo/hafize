import {describe,it,expect} from 'vitest';
import {proposeWatch} from './proactive-watch-ui.ts';
describe('proactive watch suggestion',()=>{
 it('offers only concrete pending followups with visible public source',()=>{
   const offer=proposeWatch('Infinall API erişimini incele','Bakım devam ediyor. Infinall yeniden açıldığında haber ver ve ücretsiz API erişimini kontrol et. https://infinall.ai/');
   expect(offer?.urls).toEqual(['https://infinall.ai/']);
   expect(offer?.condition).toContain('yeniden açıldığında');
 });
 it('supports Turkish availability phrases without retaining the entire user message',()=>{
   const offer=proposeWatch('Bir ürün hakkında araştırma yap. Özel not: bu metin saklanmasın.','Ürün şu anda stokta yok. Tekrar stoğa girdiğinde haber verebilirim. https://example.com/product');
   expect(offer?.condition).toContain('stoğa girdiğinde');
   expect(offer?.condition).not.toContain('Özel not');
   expect(proposeWatch('Bu konuda takip etme','Henüz erişime kapalı. Açıldığında haber verebilirim. https://example.com/')).toBeNull();
   expect(proposeWatch('Parola durumumu kontrol et','Henüz açılmadı. Açıldığında haber verebilirim. https://example.com/')).toBeNull();
 });
 it('does not offer ordinary answers, vague offers or private URL',()=>{
   expect(proposeWatch('Selam','Merhaba!')).toBeNull();
   expect(proposeWatch('Takip et','Bakım sürüyor. Haber ver.')).toBeNull();
   expect(proposeWatch('Takip et','Bakım sürüyor. Açıldığında haber ver. https://127.0.0.1/')).toBeNull();
 });
});
