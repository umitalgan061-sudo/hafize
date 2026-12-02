import {GitHubReadError} from './github-read.ts';
const MAX_BYTES=2*1024*1024;
type Finding={code:string;path?:string;line?:number;column?:number;exitCode?:number;timeoutMs?:number};
/** Extract fixed diagnostics only, never raw log lines, signed URLs, commands,
 * source fragments or credentials. Logs are untrusted evidence, not instructions. */
export function summarizeCiFailure(raw:string):Finding[]{
 const out:Finding[]=[];const seen=new Set<string>();let current:Finding|undefined;
 const add=(f:Finding)=>{const key=JSON.stringify(f);if(!seen.has(key)&&out.length<24){seen.add(key);out.push(f);}};
 for(const original of raw.split(/\r?\n/)){
  const line=original.replace(/\x1b\[[0-9;]*[A-Za-z]/g,'');
  const timeout=line.match(/\b(?:Timeout|timeout)\s+(\d{1,7})ms exceeded\b/);
  const code=timeout?'TIMEOUT':/\b(?:AssertionError|ERR_ASSERTION)\b/.test(line)?'ASSERTION_FAILED':/\b(?:ModuleNotFoundError|ERR_MODULE_NOT_FOUND|Cannot find module)\b/.test(line)?'MODULE_NOT_FOUND':/\bSyntaxError\b/.test(line)?'SYNTAX_ERROR':/\b(?:ReferenceError|NameError)\b/.test(line)?'UNDEFINED_NAME':/\bTypeError\b/.test(line)?'TYPE_ERROR':null;
  if(code){if(current)add(current);current={code,...(timeout?{timeoutMs:Number(timeout[1])}:{})};}
  // Only repository-relative paths rooted at the CI workspace, without
  // traversal or arbitrary absolute paths, and numeric source positions.
  const loc=line.match(/\/home\/runner\/work\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/([A-Za-z0-9_./-]+\.(?:[cm]?[jt]sx?|py|css|html)):(\d{1,7})(?::(\d{1,7}))?/);
  if(current&&loc&&!loc[1]!.split('/').some(p=>!p||p==='.'||p==='..'||p.startsWith('.'))&&!/(?:secret|token|credential|private[-_]?key|password|auth)/i.test(loc[1]!)){
   add({...current,path:loc[1]!,line:Number(loc[2]),...(loc[3]?{column:Number(loc[3])}:{})});current=undefined;
  }
  const exit=line.match(/Process completed with exit code (\d{1,3})\b/);
  if(exit)add({code:'NONZERO_EXIT',exitCode:Number(exit[1])});
 }
 if(current)add(current);
 return out;
}
export function trustedCiLogLocation(raw:string|null):URL|null{
 try{
  const url=new URL(raw??'');
  if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash)return null;
  if(!/^[a-z0-9-]+\.blob\.core\.windows\.net$/i.test(url.hostname)&&! /^[a-z0-9-]+\.actions\.githubusercontent\.com$/i.test(url.hostname))return null;
  return url;
 }catch{return null;}
}
/** A single GitHub-issued redirect, downloaded without authentication headers.
 * Reject unexpected origins, additional redirects and oversized responses. */
export async function readCiFailureLog(response:Response,download:typeof fetch,signal:AbortSignal):Promise<{findings:Finding[];truncated:boolean}>{
 let log=response;
 if(response.status===302){
  const url=trustedCiLogLocation(response.headers.get('location'));
  await response.body?.cancel().catch(()=>{});
  if(!url)throw new GitHubReadError('GITHUB_LOG_REDIRECT_BLOCKED',502);
  log=await download(url,{method:'GET',redirect:'error',signal});
 }
 if(!log.ok||!log.body)throw new GitHubReadError('GITHUB_LOG_READ_FAILED',log.status||502);
 const reader=log.body.getReader();let count=0;const decoder=new TextDecoder();let raw='';let truncated=false;
 try{
  for(;;){signal.throwIfAborted();const part=await reader.read();if(part.done)break;
   count+=part.value.byteLength;
   if(count>MAX_BYTES){truncated=true;break;}
   raw+=decoder.decode(part.value,{stream:true});
  }
  raw+=decoder.decode();
 }finally{await reader.cancel().catch(()=>{});}
 return {findings:summarizeCiFailure(raw),truncated};
}
