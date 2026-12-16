#!/usr/bin/env node
// Hafize Intelligence Benchmark: one report per release of what each ability is measured by and how
// the measurements came out. Evidence is kept in separate tiers and never merged into one score:
//   deterministic  vitest files, no model and no network
//   simulation     the real server against an in-process fake provider
//   realModel      evals/suites run through scripts/eval.mjs against a running server: uses quota,
//                  so it runs only with --real, a --base, and a --max-cases cap it must fit under
//   acceptance     what only a person or a physical device can confirm: listed, never scored here
//   realUser       live telemetry of real turns; never part of this report, shown apart in the admin center
// Version 2 adds, per area and tier, the time spent (ms), real model calls (0 for the free tiers by
// construction: they run against no model or a fake one) and failure counts by kind.
// An area or tier without evidence is reported as "ölçülmedi". Nothing is estimated.
//
//   node scripts/intelligence-benchmark.mjs                     free tiers, compare with the last result
//   node scripts/intelligence-benchmark.mjs --save              also store the result in evals/benchmark/results
//   node --env-file=.env scripts/intelligence-benchmark.mjs --real --base http://127.0.0.1:4173 --max-cases 20
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {failureKind} from '../lib/benchmark-report.ts';

const ROOT=join(dirname(fileURLToPath(import.meta.url)),'..');
const RESULTS=join(ROOT,'evals','benchmark','results');
const args=process.argv.slice(2);
const flag=name=>args.includes('--'+name);
const option=name=>{const at=args.indexOf('--'+name);return at>=0?args[at+1]:undefined;};
const {areas}=JSON.parse(readFileSync(join(ROOT,'evals','benchmark','areas.json'),'utf8'));
const unique=list=>[...new Set(list)];

function commit(){const r=spawnSync('git',['rev-parse','--short','HEAD'],{cwd:ROOT,encoding:'utf8'});return r.status===0?r.stdout.trim():'unknown';}

/** Runs every deterministic file once and returns per-file passed/failed test counts. */
function runDeterministic(files){
  const out=mkdtempSync(join(tmpdir(),'hafize-bench-'));const report=join(out,'vitest.json');
  const started=Date.now();
  spawnSync(process.execPath,[join(ROOT,'node_modules','vitest','vitest.mjs'),'run',...files,'--reporter=json','--outputFile='+report],{cwd:ROOT,encoding:'utf8',timeout:600_000});
  const byFile=new Map(files.map(file=>[file,{passed:0,failed:0,ran:false,ms:0,errors:{}}]));
  if(existsSync(report)){
    for(const result of JSON.parse(readFileSync(report,'utf8')).testResults??[]){
      const file=files.find(name=>String(result.name).endsWith('/'+name)||result.name===name);if(!file)continue;
      const row=byFile.get(file);row.ran=true;
      for(const test of result.assertionResults??[]){
        row.ms+=Math.round(Number(test.duration)||0);
        if(test.status==='passed')row.passed++;
        else if(test.status==='failed'){row.failed++;const kind=failureKind((test.failureMessages??[]).join('\n'));row.errors[kind]=(row.errors[kind]??0)+1;}
      }
      if(result.status==='failed'&&!row.failed){row.failed=1;const kind=failureKind(result.message);row.errors[kind]=(row.errors[kind]??0)+1;}
    }
  }
  rmSync(out,{recursive:true,force:true});
  return {byFile,seconds:Math.round((Date.now()-started)/1000)};
}

function runSimulation(scripts){
  const byScript=new Map();
  for(const script of scripts){
    const started=Date.now();
    const r=spawnSync(process.execPath,[join(ROOT,script)],{cwd:ROOT,encoding:'utf8',timeout:300_000});
    const tail=String(r.stdout||'').trim().split('\n').filter(line=>line&&!/ExperimentalWarning|trace-warnings/.test(line)).slice(-1)[0]??'';
    const error=r.status===0?null:r.error?.code==='ETIMEDOUT'||r.signal?'timeout':failureKind(String(r.stderr||'').split('\n').find(line=>/Error|expected|assert/i.test(line))||'exit '+r.status);
    byScript.set(script,{ok:r.status===0,ms:Date.now()-started,seconds:Math.round((Date.now()-started)/1000),line:tail.slice(0,240),...(error?{error}:{})});
  }
  return byScript;
}

function runReal(suites){
  if(!flag('real'))return {ran:false,reason:'Kota korunuyor: --real verilmedi'};
  const base=option('base');const cap=Number(option('max-cases'));
  if(!base||!Number.isFinite(cap)||cap<=0)return {ran:false,reason:'--real için --base ve --max-cases gerekli'};
  const sizes=Object.fromEntries(suites.map(name=>[name,JSON.parse(readFileSync(join(ROOT,'evals','suites',name+'.json'),'utf8')).cases.length]));
  const total=Object.values(sizes).reduce((a,b)=>a+b,0);
  if(total>cap)return {ran:false,reason:`Toplam ${total} vaka --max-cases ${cap} sınırını aşıyor; daha az alan seçin veya sınırı bilerek artırın`};
  const bySuite=new Map();
  for(const name of suites){
    const started=Date.now();
    const r=spawnSync(process.execPath,[join(ROOT,'scripts','eval.mjs'),'run','--suite',name,'--base',base,'--concurrency','1'],{cwd:ROOT,encoding:'utf8',timeout:3_600_000,env:process.env});
    const m=/(\d+)\/(\d+) geçti/.exec(String(r.stdout));
    bySuite.set(name,m?{passed:Number(m[1]),total:Number(m[2]),ms:Date.now()-started,modelCases:Number(m[2])}:{error:'eval.mjs sonuç vermedi (çıkış '+r.status+')'});
  }
  return {ran:true,bySuite};
}

const deterministicFiles=unique(areas.flatMap(a=>a.deterministic));
const simulationScripts=flag('skip-simulation')?[]:unique(areas.flatMap(a=>a.simulation));
console.log(`Deterministik: ${deterministicFiles.length} dosya, simülasyon: ${simulationScripts.length} betik...`);
const det=runDeterministic(deterministicFiles);
const sim=runSimulation(simulationScripts);
const real=runReal(unique(areas.flatMap(a=>a.realModel)));

const result={
  benchmark:'hafize-intelligence',version:2,commit:commit(),at:new Date().toISOString(),
  tiers:{deterministic:{seconds:det.seconds},simulation:{ran:simulationScripts.length>0},realModel:real.ran?{ran:true}:{ran:false,reason:real.reason}},
  areas:areas.map(area=>{
    const files=area.deterministic.map(file=>({file,...det.byFile.get(file)}));
    const passed=files.reduce((s,f)=>s+f.passed,0),failed=files.reduce((s,f)=>s+f.failed,0);
    const scripts=area.simulation.map(script=>({script,...(sim.get(script)??{ok:null,skipped:true})}));
    const realRows=area.realModel.map(suite=>({suite,...(real.ran?real.bySuite.get(suite):{status:'ölçülmedi'})}));
    const merge=(rows)=>rows.reduce((all,row)=>{for(const [kind,count] of Object.entries(row??{}))all[kind]=(all[kind]??0)+count;return all;},{});
    const errors={deterministic:merge(files.map(f=>f.errors)),simulation:merge(scripts.map(s=>s.error?{[s.error]:1}:{}))};
    return {id:area.id,name:area.name,
      deterministic:files.length?{passed,failed,ms:files.reduce((sum,f)=>sum+(f.ms??0),0),modelCalls:0,errors:errors.deterministic,files}:{status:'ölçülmedi'},
      simulation:scripts.length?{passed:scripts.filter(s=>s.ok===true).length,failed:scripts.filter(s=>s.ok===false).length,ms:scripts.reduce((sum,x)=>sum+(x.ms??0),0),modelCalls:0,errors:errors.simulation,scripts}:{status:'ölçülmedi'},
      realModel:realRows.length?realRows:{status:'ölçülmedi'},
      acceptance:area.acceptance.length?{status:'kullanıcı veya cihaz doğrulaması bekliyor',items:area.acceptance}:{status:'tanımlanmadı'}};
  })
};

// Compare with the last stored result: a tier that passed before and fails now is a regression.
const previousFile=existsSync(RESULTS)?readdirSync(RESULTS).filter(f=>f.endsWith('.json')).sort().at(-1):undefined;
const regressions=[];
if(previousFile){
  const previous=JSON.parse(readFileSync(join(RESULTS,previousFile),'utf8'));
  for(const area of result.areas){
    const before=previous.areas?.find(a=>a.id===area.id);if(!before)continue;
    if((area.deterministic.failed??0)>(before.deterministic?.failed??0))regressions.push(`${area.name}: deterministik başarısız ${before.deterministic?.failed??0} → ${area.deterministic.failed}`);
    if((area.simulation.failed??0)>(before.simulation?.failed??0))regressions.push(`${area.name}: simülasyon başarısız ${before.simulation?.failed??0} → ${area.simulation.failed}`);
  }
  result.comparedWith={file:previousFile,commit:previous.commit,regressions};
}

for(const area of result.areas){
  const d=area.deterministic.status??`${area.deterministic.passed} geçti/${area.deterministic.failed} kaldı`;
  const s=area.simulation.status??`${area.simulation.passed}/${area.simulation.passed+area.simulation.failed} betik`;
  const r=Array.isArray(area.realModel)?area.realModel.map(x=>x.total?`${x.suite} ${x.passed}/${x.total}`:`${x.suite} ölçülmedi`).join(', '):area.realModel.status;
  console.log(`${area.name.padEnd(26)} deterministik ${d.padEnd(18)} simülasyon ${s.padEnd(12)} gerçek model ${r}`);
}
if(!real.ran)console.log('Gerçek model katmanı: '+real.reason);
if(previousFile)console.log(`Önceki sonuç ${previousFile}: ${regressions.length?regressions.join('; '):'gerileme yok'}`);
if(flag('save')){mkdirSync(RESULTS,{recursive:true});const file=join(RESULTS,`${result.at.slice(0,10)}-${result.commit}.json`);writeFileSync(file,JSON.stringify(result,null,1)+'\n');console.log('Kaydedildi: '+file.slice(ROOT.length+1));}
const failing=result.areas.some(a=>(a.deterministic.failed??0)>0||(a.simulation.failed??0)>0);
if(failing||regressions.length)process.exitCode=1;
