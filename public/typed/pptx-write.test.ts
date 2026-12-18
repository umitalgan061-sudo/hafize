import {describe,it,expect} from 'vitest';
import {XMLValidator} from 'fast-xml-parser';
import {buildPptx,parsePresentation,type Presentation} from './pptx-write.ts';
import {pptxToText} from './docx-text.ts';
import {readZip} from './xlsx-text.ts';
const deck:Presentation={slides:[
 {type:'title',title:'Ankara & Çığ',subtitle:'Aralık 2026'},
 {type:'bullets',title:'Öne çıkanlar',bullets:['<p:sp> güvenli','İkinci\nsatır']},
 {type:'table',title:'Sayılar',rows:[['Ad','Değer'],['İş','3'],['Boş','']]}
]};
describe('real PowerPoint package',()=>{
 it('writes well-formed parts with one slide part, relationship and content type per slide',async()=>{
  const entries=await readZip(buildPptx(deck)),decoder=new TextDecoder();
  for(const data of entries.values())expect(XMLValidator.validate(decoder.decode(data))).toBe(true);
  const names=[...entries.keys()];
  expect(names.filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n))).toEqual(['ppt/slides/slide1.xml','ppt/slides/slide2.xml','ppt/slides/slide3.xml']);
  for(const part of ['ppt/presentation.xml','ppt/slideMasters/slideMaster1.xml','ppt/slideLayouts/slideLayout1.xml','ppt/theme/theme1.xml','ppt/slides/_rels/slide3.xml.rels'])expect(names).toContain(part);
  const types=decoder.decode(entries.get('[Content_Types].xml'));
  for(let i=1;i<=3;i++)expect(types).toContain('PartName="/ppt/slides/slide'+i+'.xml"');
  const presentation=decoder.decode(entries.get('ppt/presentation.xml')),rels=decoder.decode(entries.get('ppt/_rels/presentation.xml.rels'));
  for(const id of presentation.match(/r:id="rId\d+"/g)!)expect(rels).toContain('Id="'+id.slice(6,-1)+'"');
  expect(new Set(rels.match(/Id="rId\d+"/g)).size).toBe(rels.match(/Id="rId\d+"/g)!.length);
  const all=[...entries.values()].map(d=>decoder.decode(d)).join('');
  expect(all).not.toMatch(/TargetMode="External"|vbaProject|oleObject|<p:sp> güvenli/);
 });
 it('round trips the text: title slide, bullets and editable table cells',async()=>{
  const bytes=buildPptx(deck),entries=await readZip(bytes),decoder=new TextDecoder();
  expect(decoder.decode(entries.get('ppt/slides/slide3.xml'))).toContain('<a:tbl>');
  expect(decoder.decode(entries.get('ppt/slides/slide2.xml'))).toContain('<a:buChar char="•"/>');
  const text=await pptxToText(bytes);
  expect(text).toContain('[Slayt 1]\nAnkara & Çığ\nAralık 2026');
  expect(text).toContain('<p:sp> güvenli');expect(text).toContain('İkinci satır');
  expect(text).toContain('İş');expect(text).toContain('[Slayt 3]');
 });
 it('rejects unknown slide kinds, extra keys, links, ragged tables and oversized decks',()=>{
  const bad=[
   {slides:[]},
   {slides:[{type:'image',title:'x',url:'https://example.com/a.png'}]},
   {slides:[{type:'bullets',title:'x',bullets:['a'],link:'https://example.com'}]},
   {slides:[{type:'title',title:'x',href:'https://example.com'}]},
   {slides:[{type:'title',title:'  '}]},
   {slides:[{type:'table',title:'x',rows:[['a','b'],['c']]}]},
   {slides:[{type:'table',title:'x',rows:[['a']]}]},
   {slides:[{type:'bullets',title:'x',bullets:Array(11).fill('a')}]},
   {slides:Array(31).fill({type:'title',title:'x'})},
   {slides:[{type:'bullets',title:'x',bullets:['a'.repeat(301)]}]},
   {slides:[{type:'title',title:'x'}],theme:'dark'}
  ];
  for(const value of bad)expect(()=>parsePresentation(JSON.stringify(value))).toThrow('ARTIFACT_PRESENTATION_INVALID');
  expect(()=>parsePresentation('{')).toThrow('ARTIFACT_PRESENTATION_INVALID');
  expect(parsePresentation(JSON.stringify({slides:[{type:'title',title:'Tek'}]}))).toEqual({slides:[{type:'title',title:'Tek'}]});
 });
});
