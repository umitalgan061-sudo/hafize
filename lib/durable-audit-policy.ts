/** Decides which account audit events are written to the durable (Upstash) store.
 * State-changing requests and failures are always kept for security review; successful
 * reads such as polling only refresh "last seen" once per interval per account. */
export const DURABLE_AUDIT_READ_INTERVAL_MS=15*60*1000;
export function createDurableAuditPolicy({intervalMs=DURABLE_AUDIT_READ_INTERVAL_MS,maxEntries=5000}={}){
  const seen=new Map<string,number>();
  let written=0,skipped=0;
  function shouldWrite(sub:string,method:string|undefined,status:number,now:number){
    const read=method==='GET'||method==='HEAD';
    if(!read||(status>=400&&status!==401&&status!==404)){written++;return true;}
    const last=seen.get(sub);
    if(last!==undefined&&now-last<intervalMs&&now>=last){skipped++;return false;}
    seen.delete(sub);seen.set(sub,now);
    if(seen.size>maxEntries)seen.delete(seen.keys().next().value!);
    written++;return true;
  }
  return {shouldWrite,status:()=>({written,skipped,tracked:seen.size})};
}
