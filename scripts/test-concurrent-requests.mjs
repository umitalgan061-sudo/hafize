// End-to-end: many requests at once against the real server entry point. Chat requests beyond the
// per-client concurrency limit must get an honest 429 (never a 500 or a half answer), accepted ones
// must stream the provider's real text, and parallel memory saves must all be stored exactly once.
// The model provider is simulated in-process with a slow answer: no real key or quota is used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {pathToFileURL} from 'node:url';

const dir=await mkdtemp(join(tmpdir(),'hafize-concurrency-'));
const preload=join(dir,'slow-provider.mjs');
await writeFile(preload,`
let active=0,peak=0;
globalThis.__providerPeak=()=>peak;
globalThis.fetch=async(input,init={})=>{
  const url=String(input instanceof Request?input.url:input);
  if(!url.startsWith('https://integrate.api.nvidia.com/'))throw new TypeError('network blocked in test');
  if(/\\/models$/.test(url))return Response.json({data:[]});
  active++;peak=Math.max(peak,active);
  try{await new Promise(r=>setTimeout(r,800));}finally{active--;}
  const body='data: '+JSON.stringify({choices:[{index:0,delta:{content:'NVIDIA canli yanit'}}]})+'\\n\\ndata: [DONE]\\n\\n';
  return new Response(body,{status:200,headers:{'content-type':'text/event-stream'}});
};`);
let child,closed,output='';
try{
  const reservation=createServer();await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve)});
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const env={PATH:process.env.PATH||'',HOME:dir,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),HAFIZE_AUTH_REQUIRED:'false',HAFIZE_DATA_DIR:join(dir,'data'),HAFIZE_WORKSPACE_DIR:join(dir,'workspace'),HAFIZE_DAILY_IMPROVEMENT:'false',NVIDIA_API_KEY:'nvapi-test-not-real'};
  child=spawn(process.execPath,['--import',pathToFileURL(preload).href,'--import','./lib/production-guard.ts','server.ts'],{env,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',d=>{output=(output+d).slice(-8000)});child.stderr.on('data',d=>{output=(output+d).slice(-8000)});
  closed=new Promise(resolve=>child.once('close',resolve));
  const base='http://127.0.0.1:'+port,deadline=Date.now()+30_000;
  for(;;){try{if((await fetch(base+'/api/health/live',{signal:AbortSignal.timeout(1000)})).ok)break;}catch{} if(Date.now()>deadline)throw Error('startup failed\n'+output); await new Promise(r=>setTimeout(r,250));}

  // 1. Ten chat messages at the same moment from one client.
  const chat=i=>fetch(base+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:'nvidia/nemotron-3.5-bolt-e4b',messages:[{role:'user',content:'Soru '+i}],max_tokens:128}),signal:AbortSignal.timeout(60_000)}).then(async r=>({status:r.status,text:await r.text()}));
  const results=await Promise.all(Array.from({length:10},(_,i)=>chat(i)));
  const statuses=results.map(r=>r.status);
  console.log('chat statuses',statuses.join(','));
  for(const r of results){
    assert.ok(r.status===200||r.status===429,'unexpected status '+r.status+' '+r.text.slice(0,200));
    if(r.status===200)assert.match(r.text,/NVIDIA canli yanit/);
    else assert.doesNotMatch(r.text,/canli yanit/);
  }
  const accepted=statuses.filter(s=>s===200).length;
  assert.ok(accepted>=1&&accepted<=4,'accepted '+accepted+' of 10 (limit is 4 at once)');
  // After the burst the same client is served again.
  const after=await chat(99);assert.equal(after.status,200,after.text.slice(0,200));

  // 2. Twenty-five different notes and five copies of one note saved in parallel.
  const save=content=>fetch(base+'/api/memory',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({content})}).then(async r=>({status:r.status,body:await r.json().catch(()=>null)}));
  const notes=Array.from({length:25},(_,i)=>'Eşzamanlılık notu '+i+' '+Date.now());
  const same='Aynı anda gelen tekrar notu '+Date.now();
  const saved=await Promise.all([...notes.map(save),...Array.from({length:5},()=>save(same))]);
  for(const r of saved)assert.ok([200,201].includes(r.status),'memory save '+r.status+' '+JSON.stringify(r.body));
  const {records}=await(await fetch(base+'/api/memory?limit=1000')).json();
  for(const note of notes)assert.equal(records.filter(x=>x.content===note).length,1,'stored once: '+note);
  assert.equal(records.filter(x=>x.content===same).length,1,'parallel duplicates stored once');
  const live=await fetch(base+'/api/health/live');assert.equal(live.status,200);
  console.log('Concurrent requests: '+accepted+'/10 chat accepted, rest honest 429, 30 parallel memory saves stored exactly once: PASS');
}catch(error){console.error(output.slice(-3000));throw error;}
finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([closed,new Promise(r=>setTimeout(()=>{child.kill('SIGKILL');r()},3000))]);}
  await rm(dir,{recursive:true,force:true});
}
