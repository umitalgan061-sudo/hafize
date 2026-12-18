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
