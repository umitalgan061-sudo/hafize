import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createLocalBrowserServer} from '../../browser-worker/local-server.mjs';

export async function verifyHandoff(browser,adapter,rounds=1){
 const scope='1'.repeat(64), pairingCode='a'.repeat(64);
 let page,opens=0,bytes=0;
 const timings={start:[],take:[],edit:[],return:[],approve:[]};
 const manager=createSessionManager({allowExercise:true,browser:{async openPage(){
  opens++;
  page=await browser.newPage({viewport:{width:1100,height:800}});
  return adapter(page);
 }}});
 const server=createLocalBrowserServer({manager,pairingCode,port:0});
 const url=await server.start()+'/v1/local';
 async function send(body,key=scope){
  const res=await fetch(url,{method:'POST',headers:{Origin:'https://hafize-free.onrender.com',Authorization:'Bearer '+pairingCode,'X-Browser-Scope':key,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const raw=await res.text();
  bytes+=Buffer.byteLength(raw);
  return JSON.parse(raw);
 }
 try{
  for(let i=0;i<rounds;i++){
   let frame;
   const command=(kind,extra={})=>({op:'exercise',kind,actionId:randomUUID(),expires:Date.now()+12000,...(frame?{id:frame.id,generation:frame.generation,revision:frame.revision}:{}),...extra});
   async function step(body,phase){
    const t=performance.now();
    frame=await send(body);
    timings[body.kind].push(performance.now()-t);
    assert.equal(frame.phase,phase,frame.error);
    assert.ok(frame.image.startsWith('/9j/'));
   }
   await step(command('start'),'waiting');
   const original=page,id=frame.id,nonce=await page.evaluate(()=>window.sample.nonce);
   assert.equal(frame.city,'Ankara');
   assert.equal(await page.evaluate(()=>window.sample.count),0);
   const stale=command('take');
   if(i===0)assert.equal((await send(stale,'b'.repeat(64))).error,'BROWSER_SESSION_EXPIRED');
   await step(command('take'),'manual');
   if(i===0)assert.equal((await send(stale)).error,'BROWSER_CONTROL_CHANGED');
   const edit=command('edit',{city:'Eskişehir',filter:'Otel'});
   await step(edit,'manual');
   if(i===0)assert.equal((await send({...edit,actionId:randomUUID()})).error,'BROWSER_STALE_DOCUMENT');
   await step(command('return'),'approval');
   assert.equal(frame.city,'Eskişehir');
   assert.equal(frame.filter,'Otel');
   assert.equal(await page.evaluate(()=>window.sample.count),0);
   const submit=command('approve',{approval:frame.approval});
   await step(submit,'verified');
   if(i===0)assert.equal((await send(submit)).verified,true);
   assert.equal(page,original);
   assert.equal(opens,i+1);
   assert.equal(frame.id,id);
   assert.deepEqual(await page.evaluate(()=>window.sample),{nonce,count:1});
   assert.equal(await page.locator('h2').innerText(),'Sonuçlar · Eskişehir · Otel');
   assert.equal((await send(command('stop'))).closed,true);
   assert.ok(page.isClosed());
  }
  const metrics=Object.entries(timings).map(([key,v])=>{
   v.sort((a,b)=>a-b);
   return key+' '+[.5,.95].map(p=>Math.round(v[Math.ceil(v.length*p)-1])).join('/');
  });
  return rounds+' tur, p50/p95 ms '+metrics.join(', ')+', yanıt baytı/tur '+Math.round(bytes/rounds);
 }finally{await manager.dispose();await server.close();}
}
