import {createLocalNimProvider} from './local-nim-provider.ts';
import {createLocalModelProvider} from './local-model-provider.ts';
import {createLocalOpenAICompatibleProvider} from './local-openai-compatible-provider.ts';
import {createModelProviderRouter} from './model-provider-router.ts';
function enabled(value:unknown):boolean{
 if(value==null||value===''||value==='0'||value==='false')return false;
 if(value==='1'||value==='true')return true;
 throw Error('INVALID_PROVIDER_RUNTIME:localEnabled');
}
export function createModelProviderRuntime({env=process.env,nvidiaComplete,fetchImpl=globalThis.fetch}:{readonly env?:Record<string,unknown>;readonly nvidiaComplete:(payload:unknown,signal?:AbortSignal)=>Promise<unknown>;readonly fetchImpl?:typeof fetch}){
 if(typeof nvidiaComplete!=='function')throw Error('INVALID_PROVIDER_RUNTIME:nvidiaComplete');
 const localEnabled=enabled(String(env.HAFIZE_LOCAL_MODEL_ENABLED??'').trim().toLowerCase());
 const protocol=String(env.HAFIZE_LOCAL_MODEL_PROTOCOL||'ollama').trim().toLowerCase();
 if(localEnabled&&!['ollama','nim','openai-compatible','openlapwing','deepseek-web'].includes(protocol))throw Error('INVALID_PROVIDER_RUNTIME:localProtocol');
 if(localEnabled&&protocol==='openlapwing'&&String(env.RENDER_SERVICE_ID??'').trim())throw Error('INVALID_PROVIDER_RUNTIME:openlapwing_requires_local_server');
 // DeepSeek Web is a user-managed browser-session proxy, not a hosted API.
 // A Render loopback address is the Render container itself, never the owner's PC.
 if(localEnabled&&protocol==='deepseek-web'&&String(env.RENDER_SERVICE_ID??'').trim())throw Error('INVALID_PROVIDER_RUNTIME:deepseek_web_requires_local_server');
 const baseUrl=String(env.HAFIZE_LOCAL_MODEL_BASE_URL||(protocol==='deepseek-web'?'http://127.0.0.1:9655/v1':protocol==='openai-compatible'?'http://127.0.0.1:1234/v1':protocol==='openlapwing'?'http://127.0.0.1:8399/v1':protocol==='nim'?'http://127.0.0.1:8000/v1':'http://127.0.0.1:11434'));
 const local=!localEnabled?null:protocol==='nim'?createLocalNimProvider({baseUrl,fetchImpl}):(protocol==='openai-compatible'||protocol==='openlapwing'||protocol==='deepseek-web')?createLocalOpenAICompatibleProvider({baseUrl,apiKey:env.HAFIZE_LOCAL_MODEL_API_KEY,fetchImpl}):createLocalModelProvider({baseUrl,fetchImpl});
 const router=createModelProviderRouter({nvidiaComplete,localComplete:local?.complete??null,localEnabled});
 return Object.freeze({complete:router.complete,resolve:router.resolve,models:(signal?:AbortSignal)=>local?local.models(signal):Promise.resolve(Object.freeze([] as string[])),publicStatus:()=>Object.freeze({defaultProvider:'nvidia',localEnabled})});
}
