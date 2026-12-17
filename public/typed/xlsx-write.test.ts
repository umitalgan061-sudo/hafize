import {describe,it,expect} from 'vitest';
import {buildXlsx} from './xlsx-write.ts';
import {readZip,xlsxToText} from './xlsx-text.ts';
import {XMLParser,XMLValidator} from 'fast-xml-parser';
describe('real Excel package',()=>{
 it('round-trips a multi-sheet workbook with Turkish strings and literal unsafe-looking cells',async()=>{
  const bytes=buildXlsx([{name:'Analiz',rows:[['Grup','Adet','Toplam','Ortalama'],['İş & <örnek>',2,7,{ratio:true,cached:3.5}],['=HYPERLINK("https://example.com")',null,true,'00123']]},{name:'Bilgi',rows:[['Özet','Çığ şüphe']]}]);
  const entries=await readZip(bytes),decoder=new TextDecoder();
  expect(entries.size).toBe(6);
  for(const data of entries.values())expect(XMLValidator.validate(decoder.decode(data))).toBe(true);
  const first=decoder.decode(entries.get('xl/worksheets/sheet1.xml'));
  const parsed=new XMLParser({ignoreAttributes:false}).parse(first);
  expect(parsed.worksheet.sheetData.row[1].c[3]).toMatchObject({f:'C2/B2',v:3.5});
  expect(first.match(/<f>/g)).toHaveLength(1);
  expect(first).toContain('t="inlineStr"');
  const text=await xlsxToText(bytes);
  expect(text).toContain('İş & <örnek>\t2\t7\t3.5');
  expect(text).toContain('00123');expect(text).toContain('Çığ şüphe');
 });
 it('rejects invalid sheet names, nonfinite numbers, oversized text and untrusted formula records',()=>{
  expect(()=>buildXlsx([{name:'A/B',rows:[]}])).toThrow();
  expect(()=>buildXlsx([{name:'A',rows:[]},{name:'a',rows:[]}])).toThrow();
  expect(()=>buildXlsx([{name:'A',rows:[[Infinity]]}])).toThrow();
  expect(()=>buildXlsx([{name:'A',rows:[['x'.repeat(32768)]]}])).toThrow();
  expect(()=>buildXlsx([{name:'A',rows:[[{ratio:true,cached:3}]]}])).toThrow();
 });
 it('writes CRC and central directory entries for every real ZIP member',()=>{
  const bytes=buildXlsx([{name:'A',rows:[['abc']]}]),view=new DataView(bytes.buffer);
  const end=bytes.length-22;expect(view.getUint32(end,true)).toBe(0x06054b50);
  let cursor=view.getUint32(end+16,true);
  const count=view.getUint16(end+10,true);expect(count).toBe(5);
  for(let i=0;i<count;i++){
    expect(view.getUint32(cursor,true)).toBe(0x02014b50);
    const offset=view.getUint32(cursor+42,true),size=view.getUint32(cursor+24,true),n=view.getUint16(offset+26,true);
    const data=bytes.subarray(offset+30+n,offset+30+n+size);
    let crc=0xffffffff;for(const byte of data){crc^=byte;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    expect(view.getUint32(cursor+16,true)).toBe((crc^0xffffffff)>>>0);
    expect(view.getUint32(offset+14,true)).toBe(view.getUint32(cursor+16,true));
    cursor+=46+view.getUint16(cursor+28,true);
  }
  expect(cursor).toBe(end);
 });
});
