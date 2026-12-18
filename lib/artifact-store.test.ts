import {describe,it,expect} from 'vitest';
import {randomBytes,createHash} from 'node:crypto';
import {openHafizeDb} from './hafize-db.ts';
import {createEnvelopeCrypto} from './envelope-crypto.ts';
import {ARTIFACT_TTL_MS,createArtifactStore,parseWorkbook} from './artifact-store.ts';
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

it('detects one explicit PowerPoint request and stores a real deck with its own MIME',async()=>{
 const {pptxToText}=await import('../public/typed/docx-text.ts');
 for(const q of ['Bunu PowerPoint olarak ver','5 slaytlık sunum hazırla','Bana bir sunum hazırlar mısın','Sunumu oluştur','Make a pptx deck'])expect(explicitArtifactRequest(q)).toBe('pptx');
 expect(explicitArtifactRequest('Sunum için Excel hazırla')).toBe('xlsx');
 expect(explicitArtifactRequest('Word hazırlar mısın')).toBe('docx');
 for(const q of ['PowerPoint nasıl kullanılır?','Word ve PowerPoint hazırla','Sunumum güzel geçti','"slayt hazırla" ne demek?'])expect(explicitArtifactRequest(q)).toBeNull();
 const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)}),store=createArtifactStore(db);
 try{
  const args={name:'Çeyrek.pptx',workbookJson:JSON.stringify({slides:[{type:'title',title:'Çeyrek özeti'},{type:'bullets',title:'Durum',bullets:['Canlı']}]})};
  expect(()=>store.create('u',args,crypto.forOwner('u'),undefined,'docx')).toThrow('ARTIFACT_DOCUMENT_INVALID');
  expect(()=>store.create('u',{name:'x',workbookJson:'{"slides":[{"type":"video","title":"x"}]}'},crypto.forOwner('u'),undefined,'pptx')).toThrow('ARTIFACT_PRESENTATION_INVALID');
  const receipt=store.create('u',args,crypto.forOwner('u'),undefined,'pptx');
  expect(receipt).toMatchObject({name:'Çeyrek.pptx',mime:'application/vnd.openxmlformats-officedocument.presentationml.presentation',verified:true});
  const found=store.read(receipt.id,'u',crypto.forOwner('u'))!;
  expect(found.format).toBe('pptx');
  expect(await pptxToText(found.bytes)).toContain('Çeyrek özeti');
  expect(store.read(receipt.id,'other',crypto.forOwner('other'))).toBeNull();
 }finally{db.close();}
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

describe('generated file time limit',()=>{
 const workbook={name:'Rapor',workbookJson:JSON.stringify([{name:'Veri',rows:[['Ad','Adet'],['Örnek',3]]}])};
 it('serves a file until 24 hours after it was made, then deletes it',()=>{
  let clock=Date.UTC(2026,11,18,12,0);
  const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)}),store=createArtifactStore(db,()=>clock);
  try{
   const receipt=store.create('u',workbook,crypto.forOwner('u'));
   expect(receipt.expiresAt).toBe(new Date(Date.UTC(2026,11,19,12,0)).toISOString());
   expect(receipt.markdown).toBe('[Rapor.xlsx ('+receipt.size+' bayt)](/api/files/'+receipt.id+') · 19.12.2026 15:00 tarihine kadar indirilebilir; sonra silinir. Sunucu yeniden başlarsa daha önce kaybolabilir.');
   clock+=ARTIFACT_TTL_MS-1;
   expect(store.read(receipt.id,'u',crypto.forOwner('u'))?.sha256).toBe(receipt.sha256);
   clock+=1;
   expect(store.read(receipt.id,'u',crypto.forOwner('u'))).toBeNull();
   expect(db.prepare('SELECT COUNT(*) AS n FROM generated_artifacts').get()).toEqual({n:0});
  }finally{db.close();}
 });
 it('never serves an expired file even before it is removed, and frees the owner\'s slots when a new file is made',()=>{
  let clock=Date.UTC(2026,11,18,12,0);
  const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)}),store=createArtifactStore(db,()=>clock);
  try{
   const old=Array.from({length:20},()=>store.create('u',workbook,crypto.forOwner('u')));
   expect(()=>store.create('u',workbook,crypto.forOwner('u'))).toThrow('ARTIFACT_CAPACITY');
   const other=store.create('v',workbook,crypto.forOwner('v'));
   clock+=ARTIFACT_TTL_MS;
   // A stale row that no purge has reached yet is still refused.
   db.prepare('INSERT INTO generated_artifacts(id,owner_id,name,size,sha256,content_enc,created_at,format) SELECT ?,owner_id,name,size,sha256,content_enc,?,format FROM generated_artifacts WHERE id=?').run('file_ffffffffffffffffffff',clock-ARTIFACT_TTL_MS-5,old[0]!.id);
   const fresh=store.create('u',workbook,crypto.forOwner('u'));
   expect(store.read(fresh.id,'u',crypto.forOwner('u'))).not.toBeNull();
   expect(store.read('file_ffffffffffffffffffff','u',crypto.forOwner('u'))).toBeNull();
   expect(store.read(other.id,'v',crypto.forOwner('v'))).toBeNull();
   expect(db.prepare('SELECT COUNT(*) AS n FROM generated_artifacts').get()).toEqual({n:1});
   expect(store.purgeExpired()).toBe(0);
  }finally{db.close();}
 });
});
