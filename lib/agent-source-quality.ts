import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';

/** Fixed executable/arguments, empty environment, bounded input, no source
 * execution, and no raw parser diagnostics. Syntax checking is not a build. */
export type SourceQuality='valid'|'invalid'|'unavailable'|'not_checked';
const MAX_BYTES=256*1024;
const MAX_ACTIVE=3;
const MAX_CACHE=128;
let active=0;
const cache=new Map<string,SourceQuality>();
// This program is fixed trusted code. Repository text is read only from stdin.
// Unsupported valid TS (e.g. enums) remains a project CI responsibility.
const TS_PARSER='import {readFileSync} from "node:fs"; import {stripTypeScriptTypes} from "node:module"; try { stripTypeScriptTypes(readFileSync(0,"utf8"),{mode:"strip"}); } catch(e) { process.exitCode=e?.code==="ERR_INVALID_TYPESCRIPT_SYNTAX"?1:e?.code==="ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX"?3:2; }';
function checkNode(source:string,mode:'module'|'commonjs'|'typescript'):Promise<SourceQuality>{
 if(active>=MAX_ACTIVE)return Promise.resolve('unavailable');
 active++;
 return new Promise(resolve=>{
  let child:ReturnType<typeof spawn>;
  let done=false;
  const finish=(value:SourceQuality)=>{if(!done){done=true;active--;resolve(value);}};
  try{
   child=spawn(process.execPath,mode==='typescript'?['--input-type=module','--eval',TS_PARSER]:['--check','--input-type='+mode],{
    shell:false,env:{},stdio:['pipe','ignore','ignore'],windowsHide:true,
    timeout:3000,killSignal:'SIGKILL'
   });
  }catch{finish('unavailable');return;}
  child.once('error',()=>finish('unavailable'));
  child.once('close',(code,signal)=>finish(signal?'unavailable':code===0?'valid':code===1?'invalid':mode==='typescript'&&code===3?'not_checked':'unavailable'));
  child.stdin?.on('error',()=>{/* EPIPE on early parser exit; close determines outcome. */});
  child.stdin?.end(source,'utf8');
 });
}
async function inspect(path:string,source:string):Promise<SourceQuality>{
 if(/(?:^|\/)(?:package|package-lock|npm-shrinkwrap)\.json$/.test(path)){
  try{const parsed:unknown=JSON.parse(source);return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?'valid':'invalid';}catch{return 'invalid';}
 }
 if(/\.(?:ts|mts|cts)$/i.test(path))return checkNode(source,'typescript');
 if(/\.cjs$/i.test(path))return checkNode(source,'commonjs');
 const result=await checkNode(source,'module');
 return result==='invalid'&&/\.js$/i.test(path)?checkNode(source,'commonjs'):result;
}
export async function inspectAgentSource(path:string,source:string):Promise<SourceQuality>{
 const kind=/(?:^|\/)(?:package|package-lock|npm-shrinkwrap)\.json$/.test(path)?'manifest':path.match(/\.(js|mjs|cjs|ts|mts|cts)$/i)?.[1]?.toLowerCase();
 if(!kind)return 'not_checked';
 if(Buffer.byteLength(source,'utf8')>MAX_BYTES||source.includes('\0'))return 'invalid';
 const key=kind+':'+createHash('sha256').update(source).digest('hex');
 const saved=cache.get(key);
 if(saved!==undefined){cache.delete(key);cache.set(key,saved);return saved;}
 const result=await inspect(path,source);
 if(result!=='unavailable'){
  cache.set(key,result);
  if(cache.size>MAX_CACHE)cache.delete(cache.keys().next().value!);
 }
 return result;
}
