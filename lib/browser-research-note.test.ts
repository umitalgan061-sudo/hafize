import {describe,expect,it,vi} from 'vitest';
import {researchNote,formatOutcome,rememberPage,runAgent,type AgentDeps,type AgentState,type SeenPage,type StepResponse} from '../public/typed/browser-agent-driver.ts';
import type {SharedView} from '../public/typed/local-browser-client.ts';

// A web answer names the pages it was read from and when. A price in the
// answer counts as seen only when the same amount is in a page Hafize read.

const at=Date.UTC(2026,11,17,12,5);
const page=(url:string,text:string,title='Mağaza'):SeenPage=>({url,title,text,at});

describe('research note',()=>{
 it('confirms a price that the read page shows and says where and when it was seen',()=>{
  const note=researchNote('Kulaklık 1.299,90 TL, stokta var.',[page('https://www.example.com/urun','Kablosuz kulaklık Fiyat: 1.299,90 TL Stokta')]);
  expect(note.sources).toEqual([{url:'https://www.example.com/urun',title:'Mağaza',at}]);
  expect(note.caution).toMatch(/^Fiyat ve stok bilgisi \d{2}\.\d{2}\.\d{4} \d{2}:\d{2} itibarıyla example\.com sayfasında görüldü; değişebilir/);
 });
 it('matches the same amount written in another style',()=>{
  for(const [msg,text] of [['$1,299.90','Price 1.299,90 $'],['1299 TL','Fiyat 1.299,00 TL'],['€ 45','45,00 EUR']] as const)
   expect(researchNote('Fiyat '+msg,[page('https://example.com/',text)]).caution,msg).toMatch(/itibarıyla/);
 });
 it('says plainly that a price nobody saw is not verified',()=>{
  const note=researchNote('En ucuzu 899 TL.',[page('https://a.example.com/','Fiyat 1.050 TL'),page('https://b.example.com/','Ürün tükendi')]);
  expect(note.caution).toBe('Okunan sayfalarda bulunamadı, doğrulanamadı: 899 TL. Bu tutarı kesin kabul etme.');
  expect(note.sources.map(s=>s.url)).toEqual(['https://a.example.com/','https://b.example.com/']);
 });
 it('does not let a price stand when no page was read at all',()=>{
  expect(researchNote('Oda 2.400 TL.',[]).caution).toMatch(/doğrulanamadı/);
  expect(researchNote('Otel müsait.',[]).caution).toMatch(/doğrulanamadı/);
  expect(researchNote('Sayfa açıldı.',[])).toEqual({sources:[]});
 });
 it('adds no caution to an answer with no price or availability',()=>{
  expect(researchNote('Example Domain sayfası açık.',[page('https://example.com/','Example Domain')]).caution).toBeUndefined();
 });
 it('keeps each address once, the latest reading last, at most six',()=>{
  const seen=['a','b','c','a','d','e','f','g'].map((h,i)=>({...page(`https://${h}.example.com/`,''),at:at+i}));
  const {sources}=researchNote('Tamam',seen);
  expect(sources.map(s=>s.url.slice(8,9))).toEqual(['c','a','d','e','f','g']);
 });
 it('writes the chat answer with the caution and the sources',()=>{
  const text=formatOutcome('Tamamlandı: ',{outcome:'done',message:'Fiyat 10 TL',caution:'Dikkat.',sources:[{url:'https://example.com/',title:'',at}]});
  expect(text).toMatch(/^Tamamlandı: Fiyat 10 TL\n\nDikkat\.\n\nKaynaklar:\n- example\.com \(\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}\): https:\/\/example\.com\/$/);
  expect(formatOutcome('Durdu: ',{outcome:'fail',message:'x'})).toBe('Durdu: x');
 });
 it('remembers only public https pages of a web task',()=>{
  const v=(url:string,text='')=>({url,title:'T',text} as SharedView);
  const off:AgentState={goal:'',steps:0,history:[]};
  rememberPage(off,v('https://example.com/'),at);expect(off.seen).toBeUndefined();
  const on:AgentState={goal:'',steps:0,history:[],web:true};
  rememberPage(on,v('hafize:yeni-sekme'),at);
  rememberPage(on,v('https://example.com/','x'),at);rememberPage(on,v('https://example.com/','x'),at+5);
  expect(on.seen).toEqual([{url:'https://example.com/',title:'T',text:'x',at:at+5}]);
 });
});

describe('a web task that ends with a price',()=>{
 const frame={mode:'remote-interactive',id:'12345678-1234-1234-1234-123456789012',width:1100,height:800,seq:1,image:'/9j/AAAA',controller:'agent',generation:1,approval:null};
 const view=(url:string,text:string):SharedView=>({...frame,url,status:'observed',changed:false,revision:'a'.repeat(24),title:'Ürün',headings:[],elements:[],sensitive:false,text,scroll:{y:0,max:0}} as SharedView);
 it('returns the sources it read and flags the amount it did not see',async()=>{
  const decisions:StepResponse['decision'][]=[{kind:'navigate',url:'https://shop.example.com/p',why:''},{kind:'done',message:'Ürün 749 TL.',why:''}];
  const deps:AgentDeps={observe:async()=>view('hafize:yeni-sekme',''),act:vi.fn(async()=>view('https://shop.example.com/p','Fiyat 799 TL')),approve:async()=>null,
   decide:async r=>({decision:decisions.shift()!,modelMs:1,model:'m',step:r.step}),state:()=>{},log:()=>{},signal:new AbortController().signal,clock:()=>at};
  const result=await runAgent({goal:'fiyat',steps:0,history:[],web:true},deps);
  expect(result).toMatchObject({outcome:'done',message:'Ürün 749 TL.',sources:[{url:'https://shop.example.com/p',title:'Ürün',at}]});
  expect(result.caution).toMatch(/doğrulanamadı: 749 TL/);
 });
 it('leaves a task without general web as it was',async()=>{
  const deps:AgentDeps={observe:async()=>view('hafize-test:sehir-arama',''),act:vi.fn(),approve:async()=>null,
   decide:async r=>({decision:{kind:'done',message:'100 TL',why:''},modelMs:1,model:'m',step:r.step}),state:()=>{},log:()=>{},signal:new AbortController().signal};
  expect(await runAgent({goal:'x',steps:0,history:[]},deps)).toEqual({outcome:'done',message:'100 TL'});
 });
});
