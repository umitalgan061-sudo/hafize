import {describe,it,expect} from 'vitest';
import {selectDocumentContext} from './document-context.ts';
describe('bounded document retrieval',()=>{
 it('retains relevant evidence beyond the prefix and final section with offsets',()=>{const raw='başlangıç '+('sıradan içerik '.repeat(18000))+' ANKARA KENTREHBERİ WMS BBOX kanıtı '+('normal satır '.repeat(5000))+' son bölüm';const r=selectDocumentContext(raw,'Ankara kentrehberi WMS BBOX',12000);expect(r.complete).toBe(false);expect(r.text.length).toBeLessThanOrEqual(12000);expect(r.text).toContain('WMS BBOX');expect(r.text).toContain('son bölüm');expect(r.text).toContain('başlangıç');expect(r.ranges.some(x=>x.start>200000)).toBe(true);});
 it('returns small files whole and rejects aborted selection',()=>{expect(selectDocumentContext('small','q',1000)).toMatchObject({text:'small',complete:true,selectedChars:5});const c=new AbortController();c.abort();expect(()=>selectDocumentContext('x','q',300,c.signal)).toThrow();});
 it('stays within budget for short caps and evenly samples without a query',()=>{const r=selectDocumentContext('x'.repeat(50000),'',10000);expect(r.text.length).toBeLessThanOrEqual(10000);expect(r.ranges.length).toBeGreaterThan(2);expect(r.ranges.at(-1)?.end).toBe(50000);});
 it('prefers the block with the rare question terms over blocks that only repeat common ones',()=>{
  const common='Sözleşme tarafları bu maddedeki süreye uyar. ';
  const filler=Array.from({length:60},(_,i)=>common+'Madde '+(i+2)+' genel açıklama içerir. '.repeat(40)).join('\n');
  const answer='Fesih için ihbar 30 gün önceden yapılır. ';
  const raw='Giriş bölümü. '.repeat(200)+filler+'\n'+'ek açıklama '.repeat(200)+answer+'ek açıklama '.repeat(200)+'\n'+filler+' son bölüm';
  const r=selectDocumentContext(raw,'Sözleşme taraflarının ihbar süresi nedir?',4000);
  expect(r.complete).toBe(false);expect(r.text.length).toBeLessThanOrEqual(4000);
  expect(r.text).toContain('ihbar 30 gün');
 });
});
