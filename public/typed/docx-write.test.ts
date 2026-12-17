import {describe,it,expect} from 'vitest';
import {XMLValidator} from 'fast-xml-parser';
import {buildDocx,parseWordDocument} from './docx-write.ts';
import {docxToText} from './docx-text.ts';
import {readZip} from './xlsx-text.ts';
describe('real Word package',()=>{
 it('round trips styled headings, native bullet numbering and editable table cells',async()=>{
  const bytes=buildDocx({blocks:[{type:'title',text:'Ankara & Çığ'},{type:'heading',text:'Özet'},{type:'paragraph',text:'<w:instrText> güvenli\nİkinci satır'},{type:'bullet',text:'Öğe'},{type:'table',rows:[['Ad','Değer'],['İş','3']]}]});
  const entries=await readZip(bytes),decoder=new TextDecoder();
  expect(entries.size).toBe(6);
  for(const data of entries.values())expect(XMLValidator.validate(decoder.decode(data))).toBe(true);
  const body=decoder.decode(entries.get('word/document.xml'));
  expect(body).toContain('<w:pStyle w:val="Heading1"/>');expect(body).toContain('<w:numId w:val="1"/>');expect(body).toContain('<w:tbl>');expect(body).not.toContain('<w:instrText>');
  const text=await docxToText(bytes);
  expect(text).toContain('Ankara & Çığ');expect(text).toContain('<w:instrText> güvenli');expect(text).toContain('İkinci satır');expect(text).toContain('İş\t3');
 });
 it('rejects arbitrary document XML, malformed table shapes and excessive content',()=>{
  for(const blocks of [[{type:'xml',text:'<x/>'}],[{type:'table',rows:[['a'],['b','c']]}],[{type:'paragraph',text:'a'.repeat(4001)}],[{type:'paragraph',text:'a',url:'https://example.com'}]])expect(()=>parseWordDocument(JSON.stringify({blocks}))).toThrow();
 });
});
