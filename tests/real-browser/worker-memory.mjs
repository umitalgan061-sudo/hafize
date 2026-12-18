import {readFileSync,readdirSync} from 'node:fs';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createEgressProxy} from '../../browser-worker/egress.mjs';
import {readMemoryPressure} from '../../browser-worker/memory.mjs';
import {createHeadlessBrowser} from '../../lib/headless-browser.ts';

// Memory of the cloud worker with the owner's full three-tab strip on real
// public sites. Run inside the worker's own image with the same 512 MB limit
// as the free Render instance:
//   docker build -f browser-worker/Dockerfile -t hafize-worker .
//   docker run --rm --memory=512m --memory-swap=512m -v "$PWD/tests:/app/tests:ro" hafize-worker node tests/real-browser/worker-memory.mjs
// It uses the worker's session manager (with one live tab, as server.mjs
// sets it), egress proxy, Chromium launcher and memory guard unchanged, reads the container's own cgroup counters (Node,
// Chromium and page cache; the working set leaves out the page cache the
// kernel reclaims first) after every step, and fails when the worker's guard
// stops a step or the three tabs do not all open. A run killed by the kernel
// exits 137 and fails the job.
const MIB=1024*1024;
const SITES=['https://example.com/','https://www.iana.org/help/example-domains','https://tr.wikipedia.org/wiki/Ankara'];
const read=path=>{try{return Number(readFileSync(path,'utf8').trim());}catch{return NaN;}};
const inactive=()=>{try{return Number(/^inactive_file (\d+)$/m.exec(readFileSync('/sys/fs/cgroup/memory.stat','utf8'))?.[1]||0);}catch{return 0;}};
// used: what the cgroup charges; working: minus page cache the kernel reclaims first (the guard's measure).
const cgroup=()=>{const used=read('/sys/fs/cgroup/memory.current');return {used,working:Math.max(0,used-inactive()),limit:read('/sys/fs/cgroup/memory.max')};};
const mib=n=>Math.round(n/MIB);

function chromiumPss(){
 let pss=0,n=0;
 for(const name of readdirSync('/proc')){
  if(!/^\d+$/.test(name))continue;
  try{
   if(!/chrom/i.test(readFileSync('/proc/'+name+'/comm','utf8')))continue;
   pss+=Number(/^Pss:\s+(\d+)/m.exec(readFileSync('/proc/'+name+'/smaps_rollup','utf8'))?.[1]||0)*1024;n++;
  }catch{}
 }
 return {processes:n,pssMiB:Math.round(pss/MIB)};
}

async function main(){
 const start=cgroup();
 if(!Number.isFinite(start.used)||!Number.isFinite(start.limit)||start.limit>1024*MIB)throw Error('512 MB sınırlı kapsayıcı dışında çalıştırıldı');
 const proxy=createEgressProxy({generalWeb:true});
 const browser=createHeadlessBrowser({idleMs:30000,isolatedProxy:await proxy.start()});
 let interrupted=false;
 const manager=createSessionManager({browser,memoryCheck:readMemoryPressure,generalWeb:true,allowKeyboard:true,oneLiveTab:true,report:()=>{}});
 let peakUsed=start.used,peakWorking=start.working,tripAt=null;
 // The worker's own guard (server.mjs) checks every 1.5 s; sample faster here for the peak.
 const guard=setInterval(()=>{const c=cgroup();peakUsed=Math.max(peakUsed,c.used);peakWorking=Math.max(peakWorking,c.working);const g=readMemoryPressure();if(g.pressure&&!interrupted){interrupted=true;tripAt=g.usedMiB;manager.interruptMemory();}},150);
 const scope='7'.repeat(64),run=body=>manager.execute(scope,body,scope);
 const steps=[];const mark=name=>{const c=cgroup();steps.push({step:name,usedMiB:mib(c.used),workingMiB:mib(c.working)});};
 const out={limitMiB:mib(start.limit),nodeOnly:{usedMiB:mib(start.used),workingMiB:mib(start.working)},steps};
 try{
  const {id}=await run({op:'open',url:'hafize:yeni-sekme'});mark('boş sekme');out.blankChromium=chromiumPss();
  await run({op:'control',id,kind:'take'});
  await run({op:'navigate',id,url:SITES[0]});mark(new URL(SITES[0]).hostname);
  for(const url of SITES.slice(1)){await run({op:'tab',id,action:'open',url});mark('+'+new URL(url).hostname);}
  await run({op:'tab',id,action:'switch',index:0});mark('ilk sekmeye dönüş');
  const frame=await run({op:'frame',id,active:true});
  out.tabs=(frame.tabs||[]).map(t=>new URL(t.url).hostname);
  out.activeUrl=frame.url;
  await new Promise(r=>setTimeout(r,3000));mark('3 sn sonra');out.loadedChromium=chromiumPss();
  await run({op:'close',id});mark('kapatıldı');
 }catch(error){out.error=error?.code||String(error?.message||error).slice(0,200);mark('hata');}
 finally{clearInterval(guard);await manager.dispose().catch(()=>{});browser.shutdown();proxy.close();}
 Object.assign(out,{peakUsedMiB:mib(peakUsed),peakWorkingMiB:mib(peakWorking),guardTripped:interrupted,guardTripMiB:tripAt});
 out.ok=!out.error&&!interrupted&&out.tabs?.length===3&&out.activeUrl===SITES[0];
 console.log(JSON.stringify(out));
 process.exit(out.ok?0:1);
}
await main();
