import {describe,it,expect} from 'vitest';
import {randomBytes,createHash} from 'node:crypto';
import {openHafizeDb} from './hafize-db.ts';
import {createEnvelopeCrypto} from './envelope-crypto.ts';
import {createArtifactStore,parseWorkbook} from './artifact-store.ts';
import {explicitWorkbookRequest,explicitArtifactRequest} from './artifact-intent.ts';
import {xlsxToText} from '../public/typed/xlsx-text.ts';
describe('conversational artifact',()=>{
 it('recognizes explicit Turkish requests without advertising for how-to or quoted examples',()=>{
  for(const q of ['Bana bir Excel hazırla','Bu bilgileri Excel tablosuna dönüştür','Bana XLSX olarak ver','Araştır ve Excel dosyası oluştur'])expect(explicitWorkbookRequest(q)).toBe(true);
  for(const q of ['Excel nedir?','Excel nasıl oluşturulur?','Excel oluşturma','Excel istemiyorum','"Excel hazırla" ne demek?'])expect(explicitWorkbookRequest(q)).toBe(false);
 });
 it('stores encrypted binary with verified digest and rejects corrupt/cross-owner data',async()=>{
  const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)}),store=createArtifactStore(db);
  try{
   const data={name:'Örnek',workbookJson:JSON.stringify([{name:'Veri',rows:[['Çığ','=HYPERLINK("https://example.com")'],[3,4]]}])};
   const receipt=store.create('u',data,crypto.forOwner('u'));
   const found=store.read(receipt.id,'u',crypto.forOwner('u'))!;
   expect(createHash('sha256').update(found.bytes).digest('hex')).toBe(receipt.sha256);
   expect(await xlsxToText(found.bytes)).toContain('Çığ');
   expect(store.read(receipt.id,'other',crypto.forOwner('other'))).toBeNull();
   const row=db.prepare('SELECT content_enc FROM generated_artifacts WHERE id=?').get(receipt.id);
   expect(JSON.stringify(row)).not.toContain('HYPERLINK');
   db.prepare("UPDATE generated_artifacts SET sha256='wrong' WHERE id=?").run(receipt.id);
   expect(store.read(receipt.id,'u',crypto.forOwner('u'))).toBeNull();
   expect(()=>store.create('connector:x',data,crypto.forOwner('connector:x'))).toThrow('ARTIFACT_OWNER_REQUIRED');
  }finally{db.close();}
 });
 it('rejects arbitrary formulas or malformed data without producing a receipt',()=>{
  expect(()=>parseWorkbook(JSON.stringify([{name:'x',rows:[[{formula:'=1+1'}]]}]))).toThrow('ARTIFACT_CELL_INVALID');
  expect(()=>parseWorkbook('x')).toThrow('ARTIFACT_WORKBOOK_INVALID');
 });
});

it('requires one explicit format, preserves existing xlsx, and stores Word using its true MIME',async()=>{
 const {docxToText}=await import('../public/typed/docx-text.ts');
 for(const q of ['Bunu Word olarak ver','Bana DOCX hazırla','Araştır ve Word raporu oluştur'])expect(explicitArtifactRequest(q)).toBe('docx');
 for(const q of ['Word nasıl kullanılır?','Word istemiyorum','"Word hazırla" ne demek?','Excel ve Word hazırla'])expect(explicitArtifactRequest(q)).toBeNull();
 const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)}),store=createArtifactStore(db);
 try{
  const args={name:'CBS Raporu',workbookJson:JSON.stringify({blocks:[{type:'title',text:'Ankara CBS'},{type:'paragraph',text:'Ölçüm & sonuç'}]})};
  expect(()=>store.create('u',args,crypto.forOwner('u'))).toThrow('ARTIFACT_WORKBOOK_INVALID');
  const receipt=store.create('u',args,crypto.forOwner('u'),undefined,'docx');
  expect(receipt).toMatchObject({name:'CBS Raporu.docx',mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',verified:true});
  const found=store.read(receipt.id,'u',crypto.forOwner('u'))!;
  expect(await docxToText(found.bytes)).toContain('Ölçüm & sonuç');
  expect(store.read(receipt.id,'other',crypto.forOwner('other'))).toBeNull();
  expect(()=>store.create('u',{name:'fake',workbookJson:'[{"name":"A","rows":[[1]]}]'},crypto.forOwner('u'),undefined,'docx')).toThrow('ARTIFACT_DOCUMENT_INVALID');
 }finally{db.close();}
});
