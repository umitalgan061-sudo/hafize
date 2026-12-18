// Who holds the helper's port: a Hafize helper (it answers an unpaired request with its own refusal), another
// program, or nobody. It sends no pairing code and stops nothing: closing a program stays the owner's step.
import http from 'node:http';
import {LOCAL_BROWSER_ORIGINS,LOCAL_BROWSER_PORT} from '../browser-worker/local-server.mjs';
export function identifyPortHolder(port=LOCAL_BROWSER_PORT,timeoutMs=1500){
 return new Promise(resolve=>{
  const req=http.request({host:'127.0.0.1',port,path:'/v1/local',method:'POST',headers:{Origin:LOCAL_BROWSER_ORIGINS[0],Host:'127.0.0.1:'+port,'Content-Type':'application/json'},timeout:timeoutMs},res=>{
   let body='';res.setEncoding('utf8');
   res.on('data',chunk=>{if(body.length<512)body+=chunk;});
   res.on('end',()=>{let error=null;try{error=JSON.parse(body)?.error;}catch{}resolve(res.statusCode===401&&error==='LOCAL_PAIRING_REQUIRED'?'helper':'other');});
   res.on('error',()=>resolve('other'));
  });
  req.on('timeout',()=>{req.destroy();resolve('other');});
  req.on('error',error=>resolve(error?.code==='ECONNREFUSED'?'free':'other'));
  req.end('{}');
 });
}
