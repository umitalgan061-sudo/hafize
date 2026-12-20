// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {classifyIntent,foldTurkish,INTENTS,type Intent} from './intent-classifier.ts';

// The 15-category Turkish routing pool (tests/eval/turkish-routing-pool.json), written
// before any rule change. "holdout" rows were never used to choose a rule; "dev" rows were.
// Measured on 18 Dec 2026: before the rule changes 459/525 (87.4 %, holdout 88.1 %); after
// the first round, from dev misses only, holdout 92.9 % (the clean independent figure);
// after a second dev-only change 504/525 (96 %, holdout 93.8 %, holdout misses seen by then).
// These floors sit at the measured values so a change that makes routing worse fails;
// they are never lowered to make a change pass.
type Case={text:string;intent:Intent;category:string;split:'dev'|'holdout'};
const {cases}=JSON.parse(readFileSync(new URL('../tests/eval/turkish-routing-pool.json',import.meta.url),'utf8')) as {cases:Case[]};
const CATEGORIES=['gunluk','yazim','karaktersiz','konusma','eksik','referans','cok_adimli','matematik','kod','belge','cbs','web','sesli','belirsiz','arac'];
const key=(t:string)=>foldTurkish(t.toLocaleLowerCase('tr-TR')).replace(/[’'`.,?!]/g,'').replace(/\s+/g,' ').trim();
const accuracy=(rows:Case[])=>rows.filter(c=>classifyIntent(c.text).intent===c.intent).length/rows.length;

describe('Turkish routing evaluation pool',()=>{
 it('has 500+ distinct labelled sentences in all 15 categories, apart from the classifier\'s own examples',()=>{
  expect(cases.length).toBeGreaterThanOrEqual(500);
  expect(new Set(cases.map(c=>key(c.text))).size).toBe(cases.length);
  for(const cat of CATEGORIES)expect(cases.filter(c=>c.category===cat).length,cat).toBeGreaterThanOrEqual(30);
  expect(new Set(cases.map(c=>c.category))).toEqual(new Set(CATEGORIES));
  for(const c of cases)expect(INTENTS).toContain(c.intent);
  expect(cases.filter(c=>c.split==='holdout').length).toBeGreaterThanOrEqual(200);
  // No sentence (or its Turkish-letterless form) is copied from the sets the rules were built on.
  const tuning=['intent-classifier.test.ts','intent-similarity.test.ts','expert-routing-turkish.test.ts','intent-prototypes.json'].map(f=>readFileSync(new URL('./'+f,import.meta.url),'utf8')).join('\n');
  const seen=new Set([...tuning.matchAll(/['"]([^'"]{4,200})['"]/g)].map(m=>key(m[1]!)));
  expect(cases.filter(c=>seen.has(key(c.text))).map(c=>c.text)).toEqual([]);
 });
 it('routes at least 95 % of the pool and 93 % of the holdout part correctly',()=>{
  expect(accuracy(cases)).toBeGreaterThanOrEqual(0.95);
  expect(accuracy(cases.filter(c=>c.split==='holdout'))).toBeGreaterThanOrEqual(0.93);
 });
 it('keeps every category at 85 % or more',()=>{
  for(const cat of CATEGORIES){const rows=cases.filter(c=>c.category===cat);expect(accuracy(rows),cat+': '+rows.filter(c=>classifyIntent(c.text).intent!==c.intent).map(c=>c.text).join(' | ')).toBeGreaterThanOrEqual(0.85);}
 });
 it('reads the general cases the first round fixed',()=>{
  const want:ReadonlyArray<readonly [string,Intent]>=[
   ['Koordinat sistemi nedir','question'],['Bu dilekçeyi daha resmi hale getir','question'],['Müziği aç','device'],
   ['son e postalarımı göster','email'],['Takvime cuma 10da görüşme ekle','schedule'],['Tüm testleri baştan çalıştır','develop'],
   ['Biraz yukarı kaydır','browse'],['Önceki sekmeye geç','browse'],['yarın hava','weather'],['havva nasıl yarın','weather'],
   ['Yüzde 20 indirimli 500 liralık ürün kaç lira','question'],['Altının güncel gram fiyatı ne','research'],['youtube u aç','browse']
  ];
  for(const [text,intent] of want)expect(classifyIntent(text).intent,text).toBe(intent);
 });
});

describe('locked independent Turkish routing set v2',()=>{
 type Locked={sha256:string;cases:Array<{text:string;intent:Intent;category:string}>};
 const v2=JSON.parse(readFileSync(new URL('../tests/eval/turkish-routing-holdout-v2.json',import.meta.url),'utf8')) as Locked;
 const dev=JSON.parse(readFileSync(new URL('../tests/eval/turkish-routing-dev-v2.json',import.meta.url),'utf8')) as {cases:Array<{text:string;intent:Intent}>};
 const devKeys=new Set(dev.cases.map(c=>key(c.text)));
 const tuned=new Set([...cases.map(c=>key(c.text)),...devKeys]);
 const KNOWN_OVERLAP=['hmm','yarın hava','el fenerini aç','hafızanda benimle ilgili ne var','bir dairenin alanı nasıl hesaplanır','asal sayı nedir','türev ne işe yarar','euro bugun kac lira','bu regex neden eşleşmiyor'];
 it('is unchanged since it was locked on 20 Dec 2026 and shares no sentence with the tuning sets',async()=>{
  const {createHash}=await import('node:crypto');
  expect(createHash('sha256').update(JSON.stringify(v2.cases)).digest('hex')).toBe(v2.sha256);
  expect(v2.sha256).toBe('f51a9f3b5d6ad1407ca0f6df105809eef91d5c1706998f45b6b677ffa09833b9');
  expect(v2.cases.length).toBe(230);
  // Nine short sentences were written again by chance and also stand in the 18 Dec pool; they are known and
  // measured apart. The second development set shares none.
  expect(v2.cases.filter(c=>tuned.has(key(c.text))).map(c=>c.text)).toEqual(KNOWN_OVERLAP);
  expect(v2.cases.filter(c=>devKeys.has(key(c.text)))).toEqual([]);
 });
 it('routes at least 91 % of the independent set and of its fresh part (20 Dec 2026: 85.2 % at lock, then 90.9 %, then 91.7 % and 91.4 %; the 95 % goal is not met yet)',()=>{
  expect(accuracy(v2.cases as Case[])).toBeGreaterThanOrEqual(0.91);
  expect(accuracy(v2.cases.filter(c=>!tuned.has(key(c.text))) as Case[])).toBeGreaterThanOrEqual(0.91);
 });
 it('routes at least 99 % of the second development set',()=>{
  expect(accuracy(dev.cases as Case[])).toBeGreaterThanOrEqual(0.99);
 });
 it('repairs one dropped or swapped letter in a trigger word, but never a real word',()=>{
  expect(classifyIntent('ankarada yağmr var mı').intent).toBe('weather');
  expect(classifyIntent('her sabh 8de günlük özet gönder').intent).toBe('schedule');
  expect(classifyIntent('fotosentez nedri').intent).toBe('question');
  expect(classifyIntent('bu cümleyi daha resmi yaz').intent).toBe('question');
  expect(classifyIntent('çocukluk hatıra defterim').intent).not.toBe('memory');
  expect(classifyIntent('nasil daha iyi not alirim').intent).not.toBe('memory');
 });
});
