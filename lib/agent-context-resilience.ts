type Row=Record<string,unknown>;
const record=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v)).length;
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{40}$/i.test(v);
/** A provider-only copy: preserve system/user instructions, tool call IDs,
 * assistant proposals, all write receipts and current read batch. Only old
 * verified GitHub file contents may be evicted. The canonical conversation
 * and server journal are never modified. */
export function compactGitHubRound<T>(payload:T,{targetBytes=48_000,keepRecent=2}:{
 targetBytes?:number;keepRecent?:number
}={}):{payload:T;evicted:number;before:number;after:number}{
 const before=bytes(payload);
 if(before<=targetBytes||!record(payload)||!Array.isArray(payload.messages))return {payload,evicted:0,before,after:before};
 const messages=payload.messages as unknown[];
 let lastAssistant=-1;
 for(let i=messages.length-1;i>=0;i--){const m=messages[i];if(record(m)&&m.role==='assistant'&&Array.isArray(m.tool_calls)){lastAssistant=i;break;}}
 const candidates:{i:number;result:Row;value:Row}[]=[];
 for(const [i,m] of messages.entries()){
  if(i>=lastAssistant||!record(m)||m.role!=='tool'||m.name!=='github_read_file'||typeof m.content!=='string')continue;
  try{
   const result:unknown=JSON.parse(m.content);
   if(!record(result)||result.ok!==true||!record(result.value))continue;
   const v=result.value;
   if(typeof v.content!=='string'||v.content.length<1200||!sha(v.sha)||typeof v.repository!=='string'||typeof v.path!=='string')continue;
   candidates.push({i,result,value:v});
  }catch{/* Invalid results remain unchanged. */}
 }
 if(!candidates.length)return {payload,evicted:0,before,after:before};
 const rows=messages.slice();let after=before,evicted=0;
 for(const {i,result,value} of candidates.slice(0,Math.max(0,candidates.length-keepRecent))){
  if(after<=targetBytes)break;
  const original=rows[i] as Row;
  const note='Eski kaynak metni model bağlamı için çıkarıldı; bu tam dosya içeriği değildir. Değişiklik için aynı ref üzerinde gereken güncel satır aralığını github_read_file ile yeniden oku. SHA tek başına kodun içeriğini göstermez.';
  const metadata=Object.fromEntries(Object.entries(value).filter(([k])=>['repository','path','ref','sha','size','startLine','endLine','totalLines','truncated'].includes(k)));
  const replacement={...original,content:JSON.stringify({...result,value:{...metadata,contentOmitted:true,note}})};
  rows[i]=replacement;after-=bytes(original)-bytes(replacement);evicted++;
 }
 const next={...payload,messages:rows} as T;
 return {payload:next,evicted,before,after:bytes(next)};
}
/** Only explicitly recognized provider codes are eligible for a model-only
 * context retry. Unknown 400, policy, auth and malformed tool histories stop. */
export function isExplicitContextLimit(error:unknown):boolean{
 if(!record(error)||error.status!==400||typeof error.detail!=='string'||error.detail.length>8192)return false;
 try{
  const envelope=JSON.parse(error.detail);
  return ['context_length_exceeded','max_context_length_exceeded'].includes(String(envelope?.error?.code??'').toLowerCase());
 }catch{return false;}
}
