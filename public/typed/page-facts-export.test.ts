import {describe,expect,it} from 'vitest';
import {inflateRawSync} from 'node:zlib';
import {exportFileName,pageFactsWorkbook,priceCell,type PageFacts} from './page-facts-export.ts';
import {xlsxToText} from './xlsx-text.ts';
import {parseBrowserIntent,parseBrowserPanelCommand} from './browser-panel-command.ts';

const inflate=async(bytes:Uint8Array)=>new Uint8Array(inflateRawSync(bytes));
const facts:PageFacts={url:'https://www.example.com.tr/otel',title:'Antalya otelleri | Örnek',tables:[
 {caption:'Oda fiyatları',headers:['Oda','Gece'],rows:[['Standart','2.450 TL'],['Deniz manzaralı','3.100 TL']]},
 {caption:'',headers:[],rows:[['Giriş','14:00']]}
],offers:[{name:'Standart oda',price:'2.450,00',currency:'TRY',availability:'limited'}]};

describe("live tab → Excel export",()=>{
 it.each(["Buradaki bilgileri Excel'e aktar","bu sayfadaki fiyatları excel’e aktar","Tabloyu Excel olarak indir","hafize, sonuçları excele kaydet"])('recognises %s as a local export, never a new live-tab task',raw=>{
  expect(parseBrowserPanelCommand(raw)).toEqual({kind:'exportExcel'});
  expect(parseBrowserIntent(raw)).toBeNull();
 });
 it.each(['Excel nedir',"Excel'e nasıl aktarılır?",'bu sayfadaki fiyatları karşılaştır'])('leaves %s alone',raw=>{
  expect(parseBrowserPanelCommand(raw)).toBeNull();
 });
 it('writes every table, the product data and the source into a workbook that reads back',async()=>{
  const book=pageFactsWorkbook(facts)!;
  expect(book).toMatchObject({sheets:3,rows:4});
  const text=await xlsxToText(book.bytes,inflate);
  for(const word of ['Oda fiyatları','Deniz manzaralı','3.100 TL','Giriş','Ürünler','Standart oda','Az kaldı','Kaynak','https://www.example.com.tr/otel'])expect(text).toContain(word);
  expect(text).toContain('2450');
 });
 it('makes no file when Hafize read no table or product, and reads prices as numbers only when unambiguous',()=>{
  expect(pageFactsWorkbook({...facts,tables:[],offers:[]})).toBeNull();
  expect(priceCell('1.299,90')).toBe(1299.9);
  expect(priceCell('1,299.90')).toBe(1299.9);
  expect(priceCell('12,50')).toBe(12.5);
  expect(priceCell('899')).toBe(899);
  expect(priceCell('2.450')).toBe(2450);
  expect(priceCell('yaklaşık 500')).toBe('yaklaşık 500');
  expect(exportFileName('Antalya otelleri | Örnek')).toBe('Antalya otelleri Örnek.xlsx');
  expect(exportFileName('***')).toBe('sayfa.xlsx');
 });
 it('keeps sheet names valid and distinct',async()=>{
  const book=pageFactsWorkbook({...facts,tables:[{caption:'Fiyat/Stok [güncel]',headers:['a'],rows:[['1']]},{caption:'Fiyat/Stok [güncel]',headers:['b'],rows:[['2']]}],offers:[]})!;
  expect(book.sheets).toBe(2);
  const text=await xlsxToText(book.bytes,inflate);
  expect(text).toContain('Fiyat Stok güncel');
 });
});
