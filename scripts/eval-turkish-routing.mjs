// Measures Hafize's model-free Turkish intent router (lib/intent-classifier.ts) on the
// 15-category evaluation pool in tests/eval/turkish-routing-pool.json. Prints overall,
// per split (dev = may guide rule changes, holdout = never used for tuning), per
// category and per intent accuracy, and the misses. This is routing only: answer
// accuracy and task completion need a real model and are measured separately.
// It also measures the locked independent set tests/eval/turkish-routing-holdout-v2.json (written
// 20 Dec 2026 before any further rule change). Its misses stay hidden unless --show-v2-misses is
// given, so rules are not chosen by looking at them.
// Usage: node scripts/eval-turkish-routing.mjs [--json] [--show-v2-misses]
import {readFileSync} from 'node:fs';
import {classifyIntent} from '../lib/intent-classifier.ts';
const {cases}=JSON.parse(readFileSync('tests/eval/turkish-routing-pool.json','utf8'));
const tally=()=>({n:0,ok:0});const by=(m,k)=>m.get(k)??(m.set(k,tally()),m.get(k));
const split=new Map(),cat=new Map(),intent=new Map(),misses=[];let ok=0;
for(const c of cases){
 const got=classifyIntent(c.text).intent,hit=got===c.intent;if(hit)ok++;else misses.push({...c,got});
 for(const [m,k] of [[split,c.split],[cat,c.category],[intent,c.intent]]){const t=by(m,k);t.n++;if(hit)t.ok++;}
}
const v2doc=JSON.parse(readFileSync('tests/eval/turkish-routing-holdout-v2.json','utf8'));
const v2={n:v2doc.cases.length,ok:0,intent:new Map(),misses:[]};
for(const c of v2doc.cases){const got=classifyIntent(c.text).intent,hit=got===c.intent;if(hit)v2.ok++;else v2.misses.push({...c,got});const t=by(v2.intent,c.intent);t.n++;if(hit)t.ok++;}
const pct=t=>Math.round(t.ok/t.n*1000)/10;
const report={total:cases.length,correct:ok,accuracy:Math.round(ok/cases.length*1000)/10,split:Object.fromEntries([...split].map(([k,t])=>[k,{...t,accuracy:pct(t)}])),category:Object.fromEntries([...cat].map(([k,t])=>[k,{...t,accuracy:pct(t)}])),intent:Object.fromEntries([...intent].map(([k,t])=>[k,{...t,accuracy:pct(t)}])),misses,holdoutV2:{total:v2.n,correct:v2.ok,accuracy:pct(v2),intent:Object.fromEntries([...v2.intent].map(([k,t])=>[k,{...t,accuracy:pct(t)}])),...(process.argv.includes('--show-v2-misses')?{misses:v2.misses}:{})}};
if(process.argv.includes('--json'))console.log(JSON.stringify(report,null,1));
else{
 console.log(`Toplam ${ok}/${cases.length} (%${report.accuracy})`);
 for(const [k,t] of split)console.log(`  ${k}: ${t.ok}/${t.n} (%${pct(t)})`);
 console.log('Kategori:');for(const [k,t] of cat)console.log(`  ${k}: ${t.ok}/${t.n} (%${pct(t)})`);
 console.log('Niyet:');for(const [k,t] of intent)console.log(`  ${k}: ${t.ok}/${t.n} (%${pct(t)})`);
 console.log('Kaçanlar:');for(const m of misses)console.log(`  [${m.split}/${m.category}] ${m.intent} → ${m.got}: ${m.text}`);
 console.log(`Bağımsız küme v2 (kilitli): ${v2.ok}/${v2.n} (%${pct(v2)})`);
 for(const [k,t] of v2.intent)console.log(`  ${k}: ${t.ok}/${t.n} (%${pct(t)})`);
 if(process.argv.includes('--show-v2-misses'))for(const m of v2.misses)console.log(`  v2 [${m.category}] ${m.intent} → ${m.got}: ${m.text}`);
}
