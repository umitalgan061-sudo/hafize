import {describe,it,expect} from 'vitest';
import {randomBytes} from 'node:crypto';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {fileURLToPath} from 'node:url';
const FONTS=fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/',import.meta.url));
import {buildPdf} from './pdf-write.ts';
import {explicitArtifactRequest} from './artifact-intent.ts';
import {createArtifactStore} from './artifact-store.ts';
import {createEnvelopeCrypto} from './envelope-crypto.ts';
import {openHafizeDb} from './hafize-db.ts';
async function pdfText(bytes:Uint8Array){
 const pdf=await getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:false,disableFontFace:true,standardFontDataUrl:FONTS}).promise;
 const pages:string[]=[];
 for(let i=1;i<=pdf.numPages;i++){const c=await (await pdf.getPage(i)).getTextContent();pages.push(c.items.map((it:{str?:string;hasEOL?:boolean})=>(it.str??'')+(it.hasEOL?'\n':' ')).join(''));}
 return {pages,info:(await pdf.getMetadata()).info as {Title?:string}};
}
const latin=(bytes:Uint8Array)=>Buffer.from(bytes).toString('latin1');
describe('PDF file',()=>{
 it('writes Turkish text, bullets and tables that a PDF reader extracts back',async()=>{
  const bytes=buildPdf({blocks:[{type:'title',text:'Çeyrek Raporu: ĞÜŞİÖÇ ğüşıöç'},{type:'heading',text:'Giriş'},{type:'paragraph',text:'Iğdır, Şırnak ve İzmir; “tırnak” – € 10 °C'},{type:'bullet',text:'Madde'},{type:'table',rows:[['Ad','Değer'],['İş','3']]}]},'Çeyrek Raporu');
  const {pages,info}=await pdfText(bytes);
  expect(info.Title).toBe('Çeyrek Raporu');
  const all=pages.join('\n');
  for(const part of ['Çeyrek Raporu: ĞÜŞİÖÇ ğüşıöç','Giriş','Iğdır, Şırnak ve İzmir; “tırnak” – € 10 °C','Madde','Değer','İş','1 / 1'])expect(all).toContain(part);
 });
 it('has a correct cross-reference table and nothing that runs, links or embeds',()=>{
  const out=latin(buildPdf({blocks:[{type:'paragraph',text:'(parantez) \\ ters > /JavaScript'}]}));
  expect(out.startsWith('%PDF-1.4')).toBe(true);
  const xref=Number(/startxref\n(\d+)\n%%EOF\n$/.exec(out)![1]);
  expect(out.slice(xref,xref+4)).toBe('xref');
  const entries=[...out.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m=>Number(m[1]));
  entries.forEach((offset,i)=>expect(out.slice(offset).startsWith((i+1)+' 0 obj')).toBe(true));
  expect(out).not.toMatch(/\/JavaScript|\/JS|\/OpenAction|\/AA|\/URI|\/Launch|\/EmbeddedFile|\/FontFile/);
 });
 it('breaks long content over numbered pages and repeats a table header on each page',async()=>{
  const rows=[['Bileşen','Not'],...Array.from({length:95},(_,i)=>['Satır '+(i+1),'kısa'])];
  const {pages}=await pdfText(buildPdf({blocks:[{type:'title',text:'Uzun'},{type:'table',rows}]}));
  expect(pages.length).toBeGreaterThan(2);
  pages.forEach((page,i)=>{expect(page).toContain('Bileşen');expect(page).toContain((i+1)+' / '+pages.length);});
  expect(pages.join(' ')).toContain('Satır 95');
 });
 it('writes a table row taller than a page as labelled paragraphs instead of cutting it',async()=>{
  const tall='kelime '.repeat(560).trim();
  const {pages}=await pdfText(buildPdf({blocks:[{type:'table',rows:[['A','B','C','D','E','F','G','H'],[tall,'b','c','d','e','f','g','h']]}]}));
  const all=pages.join(' ').replace(/\s+/g,' ');
  expect(all).toContain('A: kelime kelime');
  expect(all.match(/kelime/g)!.length).toBe(560);
  expect(all).toContain('H: h');
 });
 it('opens the tool for an explicit PDF request and stores the file with its MIME',async()=>{
  for(const q of ['Raporu PDF olarak ver','PDF hazırla',"Bunu PDF'e çevir"])expect(explicitArtifactRequest(q)).toBe('pdf');
  for(const q of ["Bu PDF'i özetle","PDF'ten Excel hazırla",'PDF nedir?'])expect(explicitArtifactRequest(q)).not.toBe('pdf');
  const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)}),store=createArtifactStore(db);
  try{
   const receipt=store.create('u',{name:'Rapor',workbookJson:JSON.stringify({blocks:[{type:'title',text:'Ankara CBS'}]})},crypto.forOwner('u'),undefined,'pdf');
   expect(receipt).toMatchObject({name:'Rapor.pdf',mime:'application/pdf',verified:true});
   const found=store.read(receipt.id,'u',crypto.forOwner('u'))!;
   expect((await pdfText(found.bytes)).pages[0]).toContain('Ankara CBS');
   expect(()=>store.create('u',{name:'x',workbookJson:'{"blocks":[{"type":"script","text":"x"}]}'},crypto.forOwner('u'),undefined,'pdf')).toThrow('ARTIFACT_DOCUMENT_INVALID');
  }finally{db.close();}
 });
});
