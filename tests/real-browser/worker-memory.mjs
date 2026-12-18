import {readFileSync,readdirSync} from 'node:fs';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createEgressProxy} from '../../browser-worker/egress.mjs';
import {createHeadlessBrowser} from '../../lib/headless-browser.ts';

// Memory of the cloud worker's Chromium with the owner's full tab strip on
// real public sites. The worker on Render has 512 MB for Node and Chromium
// together, so this measures the browser process tree the way the server
// starts it (same lean flags and egress proxy, no local sandbox) and fails
// when three loaded tabs would leave the worker's Node process too little
// room. Linux only: /proc gives proportional set size (PSS), which counts
// memory shared between Chromium processes once instead of per process.
const MIB=1024*1024;
// 512 MB container minus room for the worker's own Node process and the
// memory guard's 93% line: Chromium must stay under this with three tabs.
export const CHROMIUM_BUDGET_MIB=360;
const SITES=['https://example.com/','https://www.iana.org/help/example-domains','https://tr.wikipedia.org/wiki/Ankara'];

function procs(){
 const all=new Map();
 for(const name of readdirSync('/proc')){
  if(!/^\d+$/.test(name))continue;
  try{
   const stat=readFileSync('/proc/'+name+'/stat','utf8');
   const ppid=Number(stat.slice(stat.lastIndexOf(')')+2).split(' ')[1]);
   all.set(Number(name),{ppid,cmd:readFileSync('/proc/'+name+'/cmdline','utf8')});
  }catch{}
 }
 return all;
}
// Chromium started by Hafize's launcher, as direct children of this process.
const hafizeBrowsers=all=>[...all].filter(([,p])=>p.ppid===process.pid&&p.cmd.includes('hafize-headless-')).map(([pid])=>pid);
function treeMemory(root){
 const all=procs(),pids=[root];
 for(let i=0;i<pids.length;i++)for(const [pid,p] of all)if(p.ppid===pids[i])pids.push(pid);
 let pss=0,rss=0,counted=0;
 for(const pid of pids){
  try{
   const roll=readFileSync('/proc/'+pid+'/smaps_rollup','utf8');
   pss+=Number(/^Pss:\s+(\d+)/m.exec(roll)?.[1]||0)*1024;rss+=Number(/^Rss:\s+(\d+)/m.exec(roll)?.[1]||0)*1024;counted++;
  }catch{}
 }
 return {processes:counted,pssMiB:Math.round(pss/MIB),rssMiB:Math.round(rss/MIB)};
}

export async function verifyWorkerMemory(){
 if(process.platform!=='linux')return 'ölçülmedi: işçi Linux üzerinde çalışır, /proc yalnız Linux’ta var';
 const before=new Set(hafizeBrowsers(procs()));
 const proxy=createEgressProxy({generalWeb:true});
 // The server's launch: no local sandbox flag, so the lean server arguments apply.
 const worker=createHeadlessBrowser({idleMs:30000,isolatedProxy:await proxy.start(),localSandbox:false,headroom:()=>null});
 const manager=createSessionManager({generalWeb:true,allowKeyboard:true,report:()=>{},browser:{openPage:o=>worker.openPage(o)}});
 const scope='7'.repeat(64);
 const run=body=>manager.execute(scope,body,scope);
 let root=0,peak=null,timer;
 const sample=()=>{if(!root)return;const m=treeMemory(root);if(!peak||m.pssMiB>peak.pssMiB)peak=m;};
 try{
  const opened=await run({op:'open',url:'hafize:yeni-sekme'});
  const id=opened.id;
  const started=hafizeBrowsers(procs()).filter(pid=>!before.has(pid));
  if(started.length!==1)throw Error('işçinin Chromium süreci bulunamadı: '+started.length);
  root=started[0];
  const blank=treeMemory(root);
  timer=setInterval(sample,200);
  await run({op:'control',id,kind:'take'});
  await run({op:'navigate',id,url:SITES[0]});
  for(const url of SITES.slice(1))await run({op:'tab',id,action:'open',url});
  const frame=await run({op:'frame',id,active:true});
  const tabs=(frame.tabs||[]).map(t=>new URL(t.url).hostname);
  if(tabs.length!==3)throw Error('üç sekme açılmadı: '+tabs.join(','));
  await new Promise(r=>setTimeout(r,3000));
  sample();clearInterval(timer);timer=undefined;
  const settled=treeMemory(root);
  await run({op:'close',id});
  await new Promise(r=>setTimeout(r,1500));
  const closed=treeMemory(root);
  const detail='Chromium (sunucu bayraklarıyla, '+settled.processes+' süreç): boş sekme '+blank.pssMiB+' MiB; üç sekme ('+tabs.join(', ')+') yüklüyken '+settled.pssMiB+' MiB, en yüksek '+peak.pssMiB+' MiB PSS (RSS toplamı '+peak.rssMiB+' MiB); oturum kapanınca '+closed.pssMiB+' MiB. Sınır '+CHROMIUM_BUDGET_MIB+' MiB';
  if(peak.pssMiB>CHROMIUM_BUDGET_MIB)throw Error('bellek sınırı aşıldı · '+detail);
  return detail;
 }finally{
  if(timer)clearInterval(timer);
  await manager.dispose().catch(()=>{});
  worker.shutdown?.();proxy.close();
 }
}
