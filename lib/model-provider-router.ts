const PROVIDERS=new Set(['nvidia','local','opencode-go','opencode-zen']);
export type ModelProviderId='nvidia'|'local'|'opencode-go'|'opencode-zen';
interface RouterOptions{
 readonly nvidiaComplete:(payload:unknown,signal?:AbortSignal)=>Promise<unknown>;
 readonly localComplete?:((payload:unknown,signal?:AbortSignal)=>Promise<unknown>)|null;
 readonly localEnabled?:boolean;
 readonly opencodeGoComplete?:((payload:unknown,signal?:AbortSignal)=>Promise<unknown>)|null;
 readonly opencodeZenComplete?:((payload:unknown,signal?:AbortSignal)=>Promise<unknown>)|null;
 readonly opencodeGoEnabled?:boolean;
 readonly opencodeZenEnabled?:boolean;
}
function requested(value:unknown):ModelProviderId{
 if(value==null||value==='')return'nvidia';
 if(typeof value!=='string')throw new Error('INVALID_MODEL_PROVIDER');
 const provider=value.trim().toLowerCase();
 if(!PROVIDERS.has(provider))throw new Error('INVALID_MODEL_PROVIDER');
 return provider as ModelProviderId;
}
export function createModelProviderRouter({
 nvidiaComplete,localComplete=null,localEnabled=false,
 opencodeGoComplete=null,opencodeZenComplete=null,
 opencodeGoEnabled=false,opencodeZenEnabled=false
}:RouterOptions){
 if(typeof nvidiaComplete!=='function')throw new Error('INVALID_PROVIDER_ROUTER:nvidiaComplete');
 for(const [name,fn] of [['localComplete',localComplete],['opencodeGoComplete',opencodeGoComplete],['opencodeZenComplete',opencodeZenComplete]] as const){
  if(fn!==null&&typeof fn!=='function')throw new Error('INVALID_PROVIDER_ROUTER:'+name);
 }
 for(const [name,value] of [['localEnabled',localEnabled],['opencodeGoEnabled',opencodeGoEnabled],['opencodeZenEnabled',opencodeZenEnabled]] as const){
  if(typeof value!=='boolean')throw new Error('INVALID_PROVIDER_ROUTER:'+name);
 }
 function resolve(value:unknown,{toolsRequired=false}:{readonly toolsRequired?:boolean}={}):ModelProviderId{
  const provider=requested(value);
  if(provider==='local'&&(!localEnabled||!localComplete))throw new Error('LOCAL_PROVIDER_NOT_ENABLED');
  if(provider==='opencode-go'&&(!opencodeGoEnabled||!opencodeGoComplete))throw new Error('OPENCODE_GO_NOT_CONFIGURED');
  if(provider==='opencode-zen'&&(!opencodeZenEnabled||!opencodeZenComplete))throw new Error('OPENCODE_ZEN_NOT_CONFIGURED');
  if(toolsRequired&&provider!=='nvidia'){
   if(provider==='local')throw new Error('LOCAL_PROVIDER_TOOLS_UNSUPPORTED');
   throw new Error('REMOTE_PROVIDER_TOOLS_UNSUPPORTED');
  }
  return provider;
 }
 async function complete(input:{provider?:unknown;payload?:unknown;signal?:AbortSignal;toolsRequired?:boolean}){
  const provider=resolve(input.provider,{toolsRequired:input.toolsRequired});
  if(!input.payload||typeof input.payload!=='object'||Array.isArray(input.payload))throw new Error('INVALID_PROVIDER_PAYLOAD');
  const result=provider==='local'?await localComplete!(input.payload,input.signal)
   :provider==='opencode-go'?await opencodeGoComplete!(input.payload,input.signal)
   :provider==='opencode-zen'?await opencodeZenComplete!(input.payload,input.signal)
   :await nvidiaComplete(input.payload,input.signal);
  return{provider,result};
 }
 return Object.freeze({
  resolve,complete,defaultProvider:'nvidia' as const,
  localEnabled,opencodeGoEnabled,opencodeZenEnabled
 });
}
export const MODEL_PROVIDER_IDS=Object.freeze([...PROVIDERS] as ModelProviderId[]);
