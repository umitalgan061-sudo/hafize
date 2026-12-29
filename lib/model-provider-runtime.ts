import {createLocalNimProvider} from './local-nim-provider.ts';
import {createLocalModelProvider} from './local-model-provider.ts';
import {createLocalOpenAICompatibleProvider} from './local-openai-compatible-provider.ts';
import {createOpenCodeGatewayProvider} from './opencode-gateway-provider.ts';
import {createModelProviderRouter} from './model-provider-router.ts';

function enabled(value:unknown,name='localEnabled'):boolean{
 if(value==null||value===''||value==='0'||value==='false')return false;
 if(value==='1'||value==='true')return true;
 throw Error('INVALID_PROVIDER_RUNTIME:'+name);
}
function optionalSecret(value:unknown):string|null{
 if(typeof value!=='string')return null;
 const key=value.trim();
 return key&&key.length<=4096&&!/[\u0000-\u001f\u007f]/.test(key)?key:null;
}
export function createModelProviderRuntime({env=process.env,nvidiaComplete,fetchImpl=globalThis.fetch}:{readonly env?:Record<string,unknown>;readonly nvidiaComplete:(payload:unknown,signal?:AbortSignal)=>Promise<unknown>;readonly fetchImpl?:typeof fetch}){
 if(typeof nvidiaComplete!=='function')throw Error('INVALID_PROVIDER_RUNTIME:nvidiaComplete');
 const localEnabled=enabled(String(env.HAFIZE_LOCAL_MODEL_ENABLED??'').trim().toLowerCase());
 const protocol=String(env.HAFIZE_LOCAL_MODEL_PROTOCOL||'ollama').trim().toLowerCase();
 if(localEnabled&&!['ollama','nim','openai-compatible','openlapwing'].includes(protocol))throw Error('INVALID_PROVIDER_RUNTIME:localProtocol');
 if(localEnabled&&protocol==='openlapwing'&&String(env.RENDER_SERVICE_ID??'').trim())throw Error('INVALID_PROVIDER_RUNTIME:openlapwing_requires_local_server');
 const baseUrl=String(env.HAFIZE_LOCAL_MODEL_BASE_URL||(protocol==='openai-compatible'?'http://127.0.0.1:1234/v1':protocol==='openlapwing'?'http://127.0.0.1:8399/v1':protocol==='nim'?'http://127.0.0.1:8000/v1':'http://127.0.0.1:11434'));
 const local=!localEnabled?null:protocol==='nim'?createLocalNimProvider({baseUrl,fetchImpl}):(protocol==='openai-compatible'||protocol==='openlapwing')?createLocalOpenAICompatibleProvider({baseUrl,apiKey:env.HAFIZE_LOCAL_MODEL_API_KEY,fetchImpl}):createLocalModelProvider({baseUrl,fetchImpl});

 const goFlag=enabled(String(env.HAFIZE_OPENCODE_GO_ENABLED??'').trim().toLowerCase(),'opencodeGoEnabled');
 const zenFlag=enabled(String(env.HAFIZE_OPENCODE_ZEN_ENABLED??'').trim().toLowerCase(),'opencodeZenEnabled');
 const goKey=optionalSecret(env.HAFIZE_OPENCODE_GO_API_KEY);
 const zenKey=optionalSecret(env.HAFIZE_OPENCODE_ZEN_API_KEY);
 const go=goFlag&&goKey?createOpenCodeGatewayProvider({vendor:'go',apiKey:goKey,fetchImpl}):null;
 const zen=zenFlag&&zenKey?createOpenCodeGatewayProvider({vendor:'zen',apiKey:zenKey,fetchImpl}):null;

 const router=createModelProviderRouter({
  nvidiaComplete,
  localComplete:local?.complete??null,
  localEnabled,
  opencodeGoComplete:go?.complete??null,
  opencodeZenComplete:zen?.complete??null,
  opencodeGoEnabled:Boolean(go),
  opencodeZenEnabled:Boolean(zen)
 });
 async function models(provider:'local'|'opencode-go'|'opencode-zen'='local',signal?:AbortSignal):Promise<readonly string[]>{
  if(provider==='opencode-go')return go?go.models(signal):Promise.reject(new Error('OPENCODE_GO_NOT_CONFIGURED'));
  if(provider==='opencode-zen')return zen?zen.models(signal):Promise.reject(new Error('OPENCODE_ZEN_NOT_CONFIGURED'));
  return local?local.models(signal):Object.freeze([] as string[]);
 }
 return Object.freeze({
  complete:router.complete,
  resolve:router.resolve,
  models,
  publicStatus:()=>Object.freeze({
   defaultProvider:'nvidia' as const,
   localEnabled,
   opencodeGoEnabled:Boolean(go),
   opencodeZenEnabled:Boolean(zen)
  })
 });
}
