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
// It uses the worker's session manager, egress proxy, Chromium launcher and
// memory guard unchanged, reads the container's own cgroup counter (Node,
// Chromium and page cache together, which is what the limit enforces) and
// fails when three loaded tabs reach the guard's 93% line or the tabs do not
// all open. A run killed by the kernel exits 137 and fails the job.
const MIB=1024*1024;
const SITES=['https://example.com/','https://www.iana.org/help/example-domains','https://tr.wikipedia.org/wiki/Ankara'];
const read=path=>{try{return Number(readFileSync(path,'utf8').trim());}catch{return NaN;}};
const cgroup=()=>({used:read('/sys/fs/cgroup/memory.current'),limit:read('/sys/fs/cgroup/memory.max')});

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
 const manager=createSessionManager({browser,memoryCheck:readMemoryPressure,generalWeb:true,allowKeyboard:true,report:()=>{}});
 let peak=start.used;
 // The worker's own guard (server.mjs) checks every 1.5 s; sample faster here for the peak.
 const guard=setInterval(()=>{const c=cgroup();if(c.used>peak)peak=c.used;if(readMemoryPressure().pressure&&!interrupted){interrupted=true;manager.interruptMemory();}},150);
 const scope='7'.repeat(64),run=body=>manager.execute(scope,body,scope);
 const out={limitMiB:Math.round(start.limit/MIB),nodeOnlyMiB:Math.round(start.used/MIB)};
 try{
  const {id}=await run({op:'open',url:'hafize:yeni-sekme'});
  out.blankMiB=Math.round(cgroup().used/MIB);out.blankChromium=chromiumPss();
  await run({op:'control',id,kind:'take'});
  await run({op:'navigate',id,url:SITES[0]});
  for(const url of SITES.slice(1))await run({op:'tab',id,action:'open',url});
  const frame=await run({op:'frame',id,active:true});
  out.tabs=(frame.tabs||[]).map(t=>new URL(t.url).hostname);
  await new Promise(r=>setTimeout(r,3000));
  out.loadedMiB=Math.round(cgroup().used/MIB);out.loadedChromium=chromiumPss();
  await run({op:'close',id});
 }catch(error){out.error=error?.code||String(error?.message||error).slice(0,200);}
 finally{clearInterval(guard);await manager.dispose().catch(()=>{});browser.shutdown();proxy.close();}
 out.peakMiB=Math.round(peak/MIB);out.guardTripped=interrupted;
 out.ok=!out.error&&!interrupted&&out.tabs?.length===3&&peak<0.93*start.limit;
 console.log(JSON.stringify(out));
 process.exit(out.ok?0:1);
}
await main();
