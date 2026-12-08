import {readFileSync} from 'node:fs';
const MIB=1024*1024;
export function readMemoryPressure(read=path=>readFileSync(path,'utf8')){
 const paths=[['/sys/fs/cgroup/memory.current','/sys/fs/cgroup/memory.max'],['/sys/fs/cgroup/memory/memory.usage_in_bytes','/sys/fs/cgroup/memory/memory.limit_in_bytes']];
 for(const [current,limit] of paths){
  try{
   const used=Number(read(current).trim()),max=Number(read(limit).trim());
   // Ignore unconstrained host totals and invalid cgroup values. No estimate
   // using Node RSS: the browser is a distinct process.
   if(!Number.isFinite(used)||!Number.isFinite(max)||used<0||max<128*MIB||max>8*1024*MIB)continue;
   return {known:true,usedMiB:Math.round(used/MIB),limitMiB:Math.round(max/MIB),pressure:used/max>=0.93};
  }catch{}
 }
 return {known:false,pressure:false};
}
