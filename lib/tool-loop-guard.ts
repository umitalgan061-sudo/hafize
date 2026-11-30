/** Stable semantic fingerprints prevent duplicate tool execution in long runs.
 * JSON key ordering and whitespace are irrelevant; array order is not.
 * Never cache a write result or automatically replay a mutation.
 */
function canonicalValue(value: unknown, depth = 0): unknown {
  if (depth > 32) throw new Error('tool arguments too deeply nested');
  if (Array.isArray(value)) return value.map(item => canonicalValue(item, depth + 1));
  if (value !== null && typeof value === 'object') {
    // A null-prototype object preserves even a literal "__proto__" data key.
    const normalized = Object.create(null) as Record<string, unknown>;
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record).sort()) normalized[key] = canonicalValue(record[key], depth + 1);
    return normalized;
  }
  return value;
}

function canonicalArguments(args: unknown): string {
  const raw = typeof args === 'string' ? args : '{}';
  try { return JSON.stringify(canonicalValue(typeof args === 'string' ? JSON.parse(raw) : args ?? {})); }
  catch { return raw; }
}

const REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SHA=/^[a-f0-9]{40}$/i;
function record(value:unknown):Record<string,unknown>{
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
}
function repoOf(value:unknown):string{
 return typeof value==='string'&&REPO.test(value)?value.toLowerCase():'';
}
function refreshableRead(name:unknown,args:unknown):string{
 let a:Record<string,unknown>;
 try{a=record(typeof args==='string'?JSON.parse(args):args);}catch{return '';}
 const repo=repoOf(a.repository);
 if(!repo)return '';
 if(name==='github_read_file')return typeof a.ref==='string'&&SHA.test(a.ref)?'':repo;
 if(name!=='github_inspect')return '';
 if(['project','repo','branches','pulls','pull','compare','issue'].includes(String(a.action)))return repo;
 if(['directory','commits'].includes(String(a.action)))return typeof a.ref==='string'&&SHA.test(a.ref)?'':repo;
 return '';
}
// Only named read tools and explicit transient failures qualify for recovery.
// Never retry a mutation, authorization denial, invalid input or missing path.
const RETRYABLE_READS=new Set(['github_read_file','github_inspect','web_search','web_page_read','wikipedia_lookup','news_search','exchange_rates','weather_forecast']);
const TRANSIENT_READ_ERRORS=new Set(['WEB_TIMEOUT','WEB_FETCH_FAILED','WEB_SERVICE_UNAVAILABLE','WEB_SERVICE_RATE_LIMITED','WEB_SEARCH_BLOCKED','GITHUB_READ_FAILED','GITHUB_ENDPOINT_FAILED','GITHUB_APP_TOKEN_EXCHANGE_FAILED','TOOL_TIMEOUT']);
function retryableRead(name:unknown,result:unknown):boolean {
  if(typeof name!=='string'||!RETRYABLE_READS.has(name))return false;
  const r=record(result);
  if(r.ok!==false||typeof r.error!=='string'||!TRANSIENT_READ_ERRORS.has(r.error))return false;
  if(typeof r.status==='number')return [408,429,500,502,503,504].includes(r.status);
  return ['WEB_TIMEOUT','WEB_FETCH_FAILED','WEB_SERVICE_UNAVAILABLE','WEB_SERVICE_RATE_LIMITED','WEB_SEARCH_BLOCKED','TOOL_TIMEOUT'].includes(r.error);
}
// The target must be a single mutable feature-branch file. No repo-wide
// epoch advance on a failed write; only a bounded read of that exact target.
function conflictTarget(name:unknown,args:unknown):string{
 let a:Record<string,unknown>;
 try{a=record(typeof args==='string'?JSON.parse(args):args);}catch{return '';}
 const repository=repoOf(a.repository);
 const ref=name==='github_develop'&&a.operation==='file'?a.branch:name==='github_read_file'?a.ref:null;
 const path=a.path;
 if(!repository||typeof ref!=='string'||!/^hafize\/auto-[a-z0-9][a-z0-9._-]{0,100}$/.test(ref)||ref.includes('..')||ref.endsWith('.lock')||typeof path!=='string'||!path||path.length>400||! /^[A-Za-z0-9_.\/-]+$/.test(path)||path.split('/').some(p=>!p||p==='.'||p==='..'))return '';
 return JSON.stringify([repository,ref,path]);
}
function refreshAfterWriteRejection(result:unknown):boolean{
 const r=record(result);
 return r.ok===false&&((r.status===409&&['GITHUB_PATCH_ANCHOR_NOT_UNIQUE','GITHUB_HEAD_MOVED','GITHUB_FILE_SHA_REQUIRED'].includes(String(r.error)))||(r.status===422&&r.error==='GITHUB_WRITE_FAILED'));
}
export function createToolLoopGuard(maxIdenticalCalls = 1) {
  const seen = new Map<string, number>();
  const epochs=new Map<string,number>();
  const mutationReceipts = new Set<string>();
  const retrySlots = new Set<string>();
  const usedRetrySlots = new Set<string>();
  const conflictReadSlots = new Set<string>();
  const conflictReadsUsed = new Set<string>();
  const key = (name: unknown, args: unknown): string =>
    `${typeof name === 'string' ? name : ''}\u0000${canonicalArguments(args)}\u0000${epochs.get(refreshableRead(name,args))||0}`;
  return Object.freeze({
    // Only trusted tool results can advance a repository's read epoch.
    // Mutations, immutable file reads and unrelated repos keep their original keys.
    observeGitHubMutation(name:unknown,result:unknown){
      if(name!=='github_develop'&&name!=='github_release')return;
      const outer=record(result),v=record(outer.value),repo=repoOf(v.repository);
      if(outer.ok!==true||!repo||v.existing===true)return;
      const validSha=(x:unknown)=>typeof x==='string'&&SHA.test(x);
      const positive=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
      let receipt: unknown[] | undefined;
      if(v.action==='file'&&v.verified===true&&validSha(v.commitSha)&&validSha(v.blobSha)) {
        receipt=['file',v.commitSha];
      } else if(v.action==='branch'&&typeof v.branch==='string'&&v.branch.startsWith('hafize/auto-')&&validSha(v.fromSha)) {
        receipt=['branch',v.branch,v.fromSha];
      } else if((v.action==='pull'||v.action==='open')&&positive(v.number)&&validSha(v.headSha)) {
        receipt=['pull',v.number];
      } else if(v.action==='merge'&&v.merged===true&&positive(v.number)&&validSha(v.mergeCommitSha)) {
        receipt=['merge',v.number,v.mergeCommitSha];
      }
      if(!receipt)return;
      const receiptKey=JSON.stringify([repo,...receipt]);
      // Replayed or aliased receipts must not reopen a consumed read slot.
      if(mutationReceipts.has(receiptKey))return;
      mutationReceipts.add(receiptKey);
      epochs.set(repo,(epochs.get(repo)||0)+1);
    },
    observeOutcome(name:unknown,args:unknown,result:unknown){
      const callKey=key(name,args);
      if(!seen.has(callKey)||usedRetrySlots.has(callKey))return;
      if(name==='github_develop'&&refreshAfterWriteRejection(result)){
        const target=conflictTarget(name,args);
        if(target&&!conflictReadsUsed.has(target))conflictReadSlots.add(target);
      }
      if(retryableRead(name,result))retrySlots.add(callKey);
      else if(record(result).ok===true)retrySlots.delete(callKey);
    },
    shouldRun(name: unknown, args: unknown): boolean {
      const callKey = key(name, args);
      const count = seen.get(callKey) || 0;
      seen.set(callKey, count + 1);
      if(count<maxIdenticalCalls)return true;
      const target=name==='github_read_file'?conflictTarget(name,args):'';
      if(target&&conflictReadSlots.delete(target)&&!conflictReadsUsed.has(target)){
        conflictReadsUsed.add(target);return true;
      }
      if(retrySlots.delete(callKey)&&!usedRetrySlots.has(callKey)){
        usedRetrySlots.add(callKey);
        return true;
      }
      return false;
    }
  });
}
