import {spawn} from 'node:child_process';

/** Fixed Node executable and arguments, no shell, no inherited credentials or
 * NODE_OPTIONS, no file import or execution. Never return parser stderr:
 * diagnostics can contain the owner's source. This is syntax, not a build. */
export type SourceQuality='valid'|'invalid'|'unavailable'|'not_checked';
const MAX_BYTES=256*1024;
function checkNode(source:string,mode:'module'|'commonjs'):Promise<SourceQuality>{
 return new Promise(resolve=>{
  let child:ReturnType<typeof spawn>;
  try{
   child=spawn(process.execPath,['--check','--input-type='+mode],{
    shell:false,env:{},stdio:['pipe','ignore','ignore'],windowsHide:true,
    timeout:3000,killSignal:'SIGKILL'
   });
  }catch{resolve('unavailable');return;}
  child.once('error',()=>resolve('unavailable'));
  child.once('close',(code,signal)=>resolve(signal?'unavailable':code===0?'valid':code===1?'invalid':'unavailable'));
  child.stdin?.on('error',()=>{/* EPIPE on early parser exit; close determines outcome. */});
  child.stdin?.end(source,'utf8');
 });
}
export async function inspectAgentSource(path:string,source:string):Promise<SourceQuality>{
 if(!/\.(?:js|mjs|cjs)$/i.test(path)&&!/(?:^|\/)package\.json$/.test(path))return 'not_checked';
 if(Buffer.byteLength(source,'utf8')>MAX_BYTES||source.includes('\0'))return 'invalid';
 if(/(?:^|\/)package\.json$/.test(path)){
  try{const parsed:unknown=JSON.parse(source);return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?'valid':'invalid';}catch{return 'invalid';}
 }
 if(/\.cjs$/i.test(path))return checkNode(source,'commonjs');
 const result=await checkNode(source,'module');
 // A .js file may be CommonJS or ESM; package type is not available here.
 // Never treat a parser infrastructure failure as successful validation.
 return result==='invalid'&&/\.js$/i.test(path)?checkNode(source,'commonjs'):result;
}
