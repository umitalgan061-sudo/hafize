// "Buradaki bilgileri Excel'e aktar": what Hafize last read from the live tab (its visible tables and the site's own
// product data) becomes an Excel file in the browser. Nothing is fetched again and nothing is sent to the server.
import {buildXlsx,type XlsxSheet} from './xlsx-write.ts';
import type {PageOffer,PageTable} from './local-browser-client.ts';
export type PageFacts={readonly url:string;readonly title:string;readonly tables:readonly PageTable[];readonly offers:readonly PageOffer[]};
const AVAILABILITY:Readonly<Record<string,string>>={in_stock:'Stokta',limited:'Az kaldı',preorder:'Ön sipariş',out_of_stock:'Tükendi',unknown:'Belirsiz'};
const sheetName=(value:string,taken:Set<string>)=>{
 let base=value.replace(/[\\/:?*[\]\x00-\x1f]/g,' ').replace(/^'+|'+$/g,'').replace(/\s+/g,' ').trim().slice(0,28)||'Tablo';
 let name=base,n=2;while(taken.has(name.toLowerCase()))name=(base.slice(0,26)+' '+n++);
 taken.add(name.toLowerCase());return name;
};
/** A price as a number when it is one ("1.299,90" → 1299.9), so Excel can sum it; otherwise the text as shown. */
export function priceCell(price:string):string|number{
 const t=price.trim();
 const european=/^\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?$/.test(t)||/^\d+,\d{1,2}$/.test(t);
 const english=/^\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?$/.test(t)||/^\d+\.\d{1,2}$/.test(t);
 const value=european&&!english?Number(t.replace(/\./g,'').replace(',','.')):english&&!european?Number(t.replace(/,/g,'')):/^\d+$/.test(t)?Number(t):NaN;
 return Number.isFinite(value)?value:t;
}
export function pageFactsWorkbook(facts:PageFacts):{bytes:Uint8Array;sheets:number;rows:number}|null{
 const taken=new Set<string>(),sheets:XlsxSheet[]=[];let rows=0;
 for(const table of facts.tables){
  if(!table.rows.length)continue;
  const body=table.rows.map(row=>[...row]);
  sheets.push({name:sheetName(table.caption||'Tablo '+(sheets.length+1),taken),rows:[...(table.headers.length?[[...table.headers]]:[]),...body]});
  rows+=body.length;
 }
 if(facts.offers.length){
  sheets.push({name:sheetName('Ürünler',taken),rows:[['Ürün','Fiyat','Para birimi','Stok'],...facts.offers.map(o=>[o.name,priceCell(o.price),o.currency,AVAILABILITY[o.availability]??o.availability])]});
  rows+=facts.offers.length;
 }
 if(!sheets.length)return null;
 sheets.push({name:sheetName('Kaynak',taken),rows:[['Sayfa',facts.title],['Adres',facts.url],['Not','Hafize sayfanın görünen kısmını okur; her tablodan en çok 8 satır alınır.']]});
 return {bytes:buildXlsx(sheets),sheets:sheets.length-1,rows};
}
export function exportFileName(title:string):string{
 const stem=title.replace(/[^\p{L}\p{N} _-]/gu,' ').replace(/\s+/g,' ').trim().slice(0,60);
 return (stem||'sayfa')+'.xlsx';
}
