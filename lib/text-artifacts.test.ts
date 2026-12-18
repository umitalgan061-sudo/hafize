import {describe,it,expect} from 'vitest';
import {randomBytes} from 'node:crypto';
import {buildCsv,buildIcs,buildMarkdown} from './text-artifacts.ts';
import {explicitArtifactRequest} from './artifact-intent.ts';
import {createArtifactStore} from './artifact-store.ts';
import {createEnvelopeCrypto} from './envelope-crypto.ts';
import {openHafizeDb} from './hafize-db.ts';
const text=(bytes:Uint8Array)=>new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes);
const NOW=Date.UTC(2026,11,18,12,0);
describe('CSV file',()=>{
 it('writes UTF-8 with BOM, semicolons and decimal commas, quoting only where needed',()=>{
  const out=text(buildCsv(JSON.stringify({rows:[['Ad','Adet','Not'],['Çığ',3.5,'a;b'],['İş',-2,'"tırnak"\nsatır'],['Boş',null,true]]})));
  expect(out.startsWith('\uFEFF')).toBe(true);
  expect(out.slice(1)).toBe('Ad;Adet;Not\r\nÇığ;3,5;"a;b"\r\nİş;-2;"""tırnak""\nsatır"\r\nBoş;;DOĞRU\r\n');
  expect(text(buildCsv(JSON.stringify({rows:[['a',1.5]],delimiter:','})))).toBe('\uFEFFa,1.5\r\n');
 });
 it('keeps would-be formulas as text but leaves signed numbers alone',()=>{
  const out=text(buildCsv(JSON.stringify({rows:[['=HYPERLINK("http://x")','+SUM(A1)','@cmd','-3,5','+7']]})));
  expect(out.slice(1)).toBe('"\'=HYPERLINK(""http://x"")";\'+SUM(A1);\'@cmd;-3,5;+7\r\n');
 });
 it('rejects other shapes and oversized tables',()=>{
  for(const v of [{rows:[]},{rows:[['a']],delimiter:'|'},{rows:[[{x:1}]]},{rows:[['a']],extra:1},{table:[['a']]},{rows:[Array(65).fill('a')]}])expect(()=>buildCsv(JSON.stringify(v))).toThrow('ARTIFACT_TABLE_INVALID');
 });
});
describe('Markdown file',()=>{
 it('normalises line endings and ends with one newline',()=>{
  expect(text(buildMarkdown(JSON.stringify({markdown:'# Başlık\r\n\r\n- madde\n\n\n'})))).toBe('# Başlık\n\n- madde\n');
  for(const v of [{markdown:'  '},{markdown:'a',title:'x'},{text:'a'}])expect(()=>buildMarkdown(JSON.stringify(v))).toThrow('ARTIFACT_TEXT_INVALID');
 });
});
describe('calendar file',()=>{
 it('writes Istanbul wall-clock times in UTC with reminder, escaping and folding',()=>{
  const out=text(buildIcs(JSON.stringify({events:[{title:'İZAFİYET; tiyatro, Ankara',start:'2026-12-29T20:00',end:'2026-12-29T22:30',location:'Ankara',description:'Bilet\nkapıda '+'ş'.repeat(60),reminderMinutes:120}]}),NOW));
  const lines=out.split('\r\n');
  expect(lines[0]).toBe('BEGIN:VCALENDAR');
  expect(lines).toContain('DTSTART:20261229T170000Z');
  expect(lines).toContain('DTEND:20261229T193000Z');
  expect(lines).toContain('DTSTAMP:20261218T120000Z');
  expect(lines).toContain('SUMMARY:İZAFİYET\\; tiyatro\\, Ankara');
  expect(lines).toContain('TRIGGER:-PT120M');
  for(const line of lines)expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  const unfolded=out.replace(/\r\n /g,'');
  expect(unfolded).toContain('DESCRIPTION:Bilet\\nkapıda '+'ş'.repeat(60));
  expect(out.endsWith('END:VCALENDAR\r\n')).toBe(true);
 });
 it('handles all-day spans, default one-hour length and other time zones across DST',()=>{
  const allDay=text(buildIcs(JSON.stringify({events:[{title:'İzin',start:'2026-12-30',end:'2027-01-01'}]}),NOW));
  expect(allDay).toContain('DTSTART;VALUE=DATE:20261230\r\nDTEND;VALUE=DATE:20270102');
  const hour=text(buildIcs(JSON.stringify({events:[{title:'Arama',start:'2026-07-01T09:00'}],timeZone:'Europe/Berlin'}),NOW));
  expect(hour).toContain('DTSTART:20260701T070000Z\r\nDTEND:20260701T080000Z');
  const winter=text(buildIcs(JSON.stringify({events:[{title:'Arama',start:'2026-01-15T09:00'}],timeZone:'Europe/Berlin'}),NOW));
  expect(winter).toContain('DTSTART:20260115T080000Z');
 });
 it('rejects impossible dates, reversed or mixed times, unknown zones and extra fields',()=>{
  const bad=[
   {events:[]},
   {events:[{title:'x',start:'2026-02-30T10:00'}]},
   {events:[{title:'x',start:'2026-12-29T25:00'}]},
   {events:[{title:'x',start:'2026-12-29T20:00',end:'2026-12-29T19:00'}]},
   {events:[{title:'x',start:'2026-12-29T20:00',end:'2026-12-30'}]},
   {events:[{title:'x',start:'29.12.2026 20:00'}]},
   {events:[{title:'x',start:'2026-12-29T20:00',attendees:['a@example.com']}]},
   {events:[{title:'x',start:'2026-12-29T20:00',reminderMinutes:-5}]},
   {events:[{title:' ',start:'2026-12-29'}]},
   {events:[{title:'x',start:'2026-12-29'}],timeZone:'Mars/Olympus'}
  ];
  for(const v of bad)expect(()=>buildIcs(JSON.stringify(v),NOW)).toThrow('ARTIFACT_CALENDAR_INVALID');
 });
});
describe('requests and storage',()=>{
 it('opens the file tool only for one explicit format',()=>{
  expect(explicitArtifactRequest('Bunu CSV olarak ver')).toBe('csv');
  expect(explicitArtifactRequest('Notları markdown dosyası olarak hazırla')).toBe('md');
  expect(explicitArtifactRequest('29 Aralık için takvim dosyası oluştur')).toBe('ics');
  expect(explicitArtifactRequest('Bana .ics hazırlar mısın')).toBe('ics');
  for(const q of ['CSV nedir?','Excel ve CSV hazırla','Takvimimde ne var?','Takvime ekle'])expect(explicitArtifactRequest(q)).toBeNull();
 });
 it('stores each plain file encrypted with its own type and returns the bytes it wrote',()=>{
  const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)}),store=createArtifactStore(db,()=>NOW);
  try{
   const cases=[['csv','{"rows":[["a",1]]}','text/csv; charset=utf-8'],['md','{"markdown":"# x"}','text/markdown; charset=utf-8'],['ics','{"events":[{"title":"x","start":"2026-12-29"}]}','text/calendar; charset=utf-8']] as const;
   for(const [format,json,mime] of cases){
    const receipt=store.create('u',{name:'Dosya.'+format,workbookJson:json},crypto.forOwner('u'),undefined,format);
    expect(receipt).toMatchObject({name:'Dosya.'+format,mime,verified:true});
    const found=store.read(receipt.id,'u',crypto.forOwner('u'))!;
    expect(found.format).toBe(format);expect(found.mime).toBe(mime);
   }
   expect(()=>store.create('u',{name:'x',workbookJson:'{"rows":[]}'},crypto.forOwner('u'),undefined,'csv')).toThrow('ARTIFACT_TABLE_INVALID');
   expect(()=>store.create('u',{name:'x',workbookJson:'{"events":[{"title":"x","start":"bad"}]}'},crypto.forOwner('u'),undefined,'ics')).toThrow('ARTIFACT_CALENDAR_INVALID');
  }finally{db.close();}
 });
});
