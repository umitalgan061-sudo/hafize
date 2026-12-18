import http from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import {validScope} from './policy.mjs';

export const LOCAL_BROWSER_PORT=18787;
export const LOCAL_BROWSER_ORIGINS=Object.freeze(['https://hafize-free.onrender.com','https://hafize-ua.web.app','https://hafize-ua.firebaseapp.com']);
const ALLOWED_HEADERS=new Set(['authorization','content-type','x-browser-scope']);
const ERRORS=/^BROWSER_[A-Z_]+$/;
export function createLocalBrowserServer({manager,pairingCode,available=()=>true,port=LOCAL_BROWSER_PORT,origins=LOCAL_BROWSER_ORIGINS,requestLimit=180,source=null}){
 if(!validScope(pairingCode))throw Error('LOCAL_PAIRING_INVALID');
 const expected=Buffer.from('Bearer '+pairingCode);
 const owner=createHash('sha256').update('hafize-local-owner-v1:'+pairingCode).digest('hex');
 const originSet=new Set(origins);
 let requests=0,windowStart=Date.now(),boundPort=port;
 const json=(res,status,value)=>{if(!res.destroyed){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"});res.end(JSON.stringify(value));}};
 const server=http.createServer(async(req,res)=>{
  const origin=req.headers.origin;
  // Protect against DNS rebinding and untrusted origins; no cookies or ambient auth.
  if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!=='127.0.0.1:'+boundPort||typeof origin!=='string'||!originSet.has(origin)){json(res,403,{error:'LOCAL_ORIGIN_DENIED'});return;}
  res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin, Access-Control-Request-Method, Access-Control-Request-Headers, Access-Control-Request-Private-Network');
  if(req.url!=='/v1/local'){json(res,404,{error:'NOT_FOUND'});return;}
  if(req.method==='OPTIONS'){
   const headers=String(req.headers['access-control-request-headers']||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
   if(req.headers['access-control-request-method']!=='POST'||headers.some(x=>!ALLOWED_HEADERS.has(x))){json(res,403,{error:'LOCAL_PREFLIGHT_DENIED'});return;}
   res.setHeader('Access-Control-Allow-Methods','POST');
   res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, X-Browser-Scope');
   if(req.headers['access-control-request-private-network']==='true')res.setHeader('Access-Control-Allow-Private-Network','true');
   res.setHeader('Access-Control-Max-Age','60');res.writeHead(204);res.end();return;
  }
  if(req.method!=='POST'){json(res,405,{error:'METHOD_NOT_ALLOWED'});return;}
  if(Date.now()-windowStart>=60000){requests=0;windowStart=Date.now();}
  const limited=++requests>requestLimit;
  if(requests>requestLimit*2){json(res,429,{error:'LOCAL_RATE_LIMIT'});return;}
  const auth=typeof req.headers.authorization==='string'?Buffer.from(req.headers.authorization):Buffer.alloc(0);
  if(auth.length!==expected.length||!timingSafeEqual(auth,expected)){json(res,401,{error:'LOCAL_PAIRING_REQUIRED'});return;}
  const scope=req.headers['x-browser-scope'];
  if(!validScope(scope)||String(req.headers['content-type']||'').split(';')[0].trim()!=='application/json'){json(res,400,{error:'BROWSER_REQUEST_INVALID'});return;}
  try{
   const chunks=[];let bytes=0;
   for await(const chunk of req){bytes+=chunk.length;if(bytes>4096){json(res,413,{error:'BROWSER_REQUEST_INVALID'});return;}chunks.push(chunk);}
   let data;try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{json(res,400,{error:'BROWSER_REQUEST_INVALID'});return;}
   // Taking control back is never refused by the rate limit, so the owner can always stop Hafize.
   if(limited&&!(data&&data.op==='control'&&data.kind==='take')){json(res,429,{error:'LOCAL_RATE_LIMIT'});return;}
   if(data&&typeof data==='object'&&!Array.isArray(data)&&data.op==='probe'&&Object.keys(data).length===1){json(res,200,{ok:available(),protocol:1,mode:'local-companion',...(typeof source==='string'&&/^sha256:[a-f0-9]{16}$/.test(source)?{source}:{}),...(manager.allowExercise||manager.generalWeb?{sharedTab:manager.sharedProtocol}:{}),...(manager.generalWeb?{generalWeb:true,multiTab:manager.maxTabs}:{})});return;}
   if(!available()){json(res,503,{error:'LOCAL_CHROMIUM_MISSING'});return;}
   const result=await manager.execute(scope,data,owner);json(res,200,result);
  }catch(error){const code=typeof error?.code==='string'&&ERRORS.test(error.code)?error.code:'BROWSER_WORKER_FAILED';const status=Number(error?.status);json(res,Number.isInteger(status)&&status>=400&&status<600?status:502,{error:code});}
 });
 server.requestTimeout=60000;server.headersTimeout=10000;server.maxConnections=12;
 server.on('clientError',(_err,socket)=>socket.destroy());
 return {async start(){await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});boundPort=server.address().port;return 'http://127.0.0.1:'+boundPort;},async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
