import http from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {createHeadlessBrowser} from '../lib/headless-browser.ts';
import {createEgressProxy} from './egress.mjs';
import {createSessionManager} from './session.mjs';
import {readMemoryPressure} from './memory.mjs';
import {fileURLToPath} from 'node:url';
import {WORKER_FILES,sourceFingerprint} from './fingerprint.mjs';
const token=process.env.HAFIZE_BROWSER_WORKER_TOKEN||'';
// The deployed commit, so the owner can see whether this worker is behind the main app.
const COMMIT=/^[a-f0-9]{40}$/.test(process.env.RENDER_GIT_COMMIT||'')?process.env.RENDER_GIT_COMMIT:null;
// The code it runs, comparable with the main app even when the commits differ.
const SOURCE=sourceFingerprint(fileURLToPath(new URL('..',import.meta.url)),WORKER_FILES);
if(!/^[a-f0-9]{64}$/.test(token))throw Error('BROWSER_WORKER_NOT_CONFIGURED');
// The owner's general-web tab is off unless the operator sets this exact value;
// the main app must also opt in (HAFIZE_CLOUD_GENERAL_WEB=owner-only) and admits the owner only.
// The egress proxy still refuses private networks, loopback, metadata and rebinding.
const generalWeb=process.env.HAFIZE_BROWSER_WORKER_GENERAL_WEB==='owner-only';
// A narrower owner-only mode for the ABB agricultural GIS app; it does not enable general internet egress.
const cbsOnly=process.env.HAFIZE_BROWSER_WORKER_CBS_ONLY==='owner-only'&&!generalWeb;
const proxy=createEgressProxy({generalWeb});
const address=await proxy.start();
const browser=createHeadlessBrowser({idleMs:15000,isolatedProxy:address});
// One live tab: three loaded tabs measured past the 512 MB limit (tests/real-browser/worker-memory.mjs).
const manager=createSessionManager({browser,memoryCheck:readMemoryPressure,generalWeb,cbsOnly,allowKeyboard:generalWeb||cbsOnly,oneLiveTab:true,report:event=>console.log(JSON.stringify({component:'browser-worker',...event})),onStall:()=>{browser.shutdown();setTimeout(()=>process.exit(1),1000);}});
const json=(res,status,data)=>{if(!res.destroyed){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}};
const authorized=req=>{const header=req.headers.authorization||'';const expected=Buffer.from('Bearer '+token);if(typeof header!=='string'||header.length!==expected.length)return false;const actual=Buffer.from(header);return actual.length===expected.length&&timingSafeEqual(actual,expected);};
async function body(req){
 let size=0;const chunks=[];
 for await(const chunk of req){size+=chunk.length;if(size>4096)throw Object.assign(Error('BROWSER_REQUEST_TOO_LARGE'),{status:413});chunks.push(chunk);}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Object.assign(Error('BROWSER_REQUEST_INVALID'),{status:400});}
}
// Only the main app's owner-only route marks its requests for the general web;
// the shared map viewer cannot open or steer a general-web tab, even with the flag on.
const SHARED_ONLY=new Set(['agent','control','navigate','history','tab']);
function generalPurposeAllowed(data,purpose){
 const general=data&&typeof data==='object'&&(data.op==='open'&&data.url==='hafize:yeni-sekme'||SHARED_ONLY.has(data.op));
 return !general||generalWeb&&purpose==='owner-general-web'||cbsOnly&&purpose==='owner-cbs-only'&&(data.op!=='open'||data.url==='hafize:yeni-sekme');
}
const server=http.createServer(async(req,res)=>{
 if(req.method==='GET'&&req.url==='/health'){json(res,200,{ok:browser.available,mode:'isolated-browser-worker',protocol:2,commit:COMMIT,source:SOURCE,generalWeb,cbsOnly});return;}
 if(req.method!=='POST'||req.url!=='/v1/session'){json(res,404,{error:'NOT_FOUND'});return;}
 if(!authorized(req)){json(res,401,{error:'AUTH_REQUIRED'});return;}
 try{const data=await body(req);if(!generalPurposeAllowed(data,req.headers['x-browser-purpose'])){json(res,403,{error:'BROWSER_TARGET_NOT_ALLOWED'});return;}const scope=req.headers['x-browser-scope'];const owner=req.headers['x-browser-owner']??scope;const result=await manager.execute(scope,data,owner);json(res,200,result);}
 catch(e){const status=Number(e?.status);json(res,Number.isInteger(status)&&status>=400&&status<600?status:502,{error:typeof e?.code==='string'&&/^BROWSER_[A-Z_]+$/.test(e.code)?e.code:'BROWSER_WORKER_FAILED'});}
});
server.requestTimeout=60000;server.headersTimeout=10000;server.maxConnections=24;
const timer=setInterval(()=>void manager.reap(),15000);timer.unref();
let pressureReported=false;
const memoryTimer=setInterval(()=>{const memory=readMemoryPressure();if(memory.pressure){if(!pressureReported){pressureReported=true;console.log(JSON.stringify({component:'browser-worker',event:'memory_limit_near',usedMiB:memory.usedMiB,limitMiB:memory.limitMiB}));manager.interruptMemory();}}else pressureReported=false;},1500);memoryTimer.unref();
server.listen(Number(process.env.PORT)||8080,'0.0.0.0',()=>console.log(JSON.stringify({component:'browser-worker',event:'ready',protocol:2})));
function shutdown(){clearInterval(timer);clearInterval(memoryTimer);void manager.dispose().finally(()=>{browser.shutdown();proxy.close();server.close();});}
process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
