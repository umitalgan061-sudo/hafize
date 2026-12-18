import {readFileSync} from 'node:fs';
const MIB=1024*1024;
// Page cache that the kernel reclaims before it kills anything (Chromium's
// own binary and fonts, read once at start) is charged to the cgroup too.
// Count the working set like container runtimes do: usage minus inactive file.
function inactiveFile(read,path){
 try{const text=read(path);const m=/^total_inactive_file (\d+)$/m.exec(text)||/^inactive_file (\d+)$/m.exec(text);return m?Number(m[1]):0;}catch{return 0;}
}
export function readMemoryPressure(read=path=>readFileSync(path,'utf8')){
 const paths=[['/sys/fs/cgroup/memory.current','/sys/fs/cgroup/memory.max','/sys/fs/cgroup/memory.stat'],['/sys/fs/cgroup/memory/memory.usage_in_bytes','/sys/fs/cgroup/memory/memory.limit_in_bytes','/sys/fs/cgroup/memory/memory.stat']];
 for(const [current,limit,stat] of paths){
  try{
   const total=Number(read(current).trim()),max=Number(read(limit).trim());
   const used=Number.isFinite(total)?Math.max(0,total-Math.min(total,inactiveFile(read,stat))):total;
   // Ignore unconstrained host totals and invalid cgroup values. No estimate
   // using Node RSS: the browser is a distinct process.
   if(!Number.isFinite(used)||!Number.isFinite(max)||used<0||max<128*MIB||max>8*1024*MIB)continue;
   return {known:true,usedMiB:Math.round(used/MIB),limitMiB:Math.round(max/MIB),pressure:used/max>=0.93};
  }catch{}
 }
 return {known:false,pressure:false};
}
