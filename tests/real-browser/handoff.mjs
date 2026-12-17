import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createLocalBrowserServer} from '../../browser-worker/local-server.mjs';

// One real Chromium page shared by Hafize and the person. Hafize acts only
// through structured "agent" commands (observe, type, select, submit by ref).
// The person acts only through the same "input" operation that the panel
// sends for mouse and keyboard. Both go to the page object opened once.
// The test looks at the page only the way the person looks at the frame:
// to know where on the picture a field is.
const pick=(v,q)=>{const s=[...v].sort((a,b)=>a-b);return Math.round(s[Math.max(0,Math.ceil(s.length*q)-1)]);};

export async function verifyHandoff(browser,adapter,rounds=20){
 const scope='1'.repeat(64), pairingCode='a'.repeat(64);
 let page,opens=0,bytes=0;
 const timings={take:[],input:[],return:[],agent:[]};
 const manager=createSessionManager({allowExercise:true,allowKeyboard:true,browser:{async openPage(){
  opens++;
  page=await browser.newPage({viewport:{width:1100,height:800}});
  return adapter(page);
 }}});
 const server=createLocalBrowserServer({manager,pairingCode,port:0,requestLimit:2000});
 const url=await server.start()+'/v1/local';
 async function send(body,key=scope){
  const res=await fetch(url,{method:'POST',headers:{Origin:'https://hafize-free.onrender.com',Authorization:'Bearer '+pairingCode,'X-Browser-Scope':key,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const raw=await res.text();
  bytes+=Buffer.byteLength(raw);
  return JSON.parse(raw);
 }
 const center=async selector=>{const b=await page.locator(selector).boundingBox();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)};};
 const timed=async(list,body)=>{const t=performance.now();const r=await send(body);list.push(performance.now()-t);return r;};
 try{
  const probe=await send({op:'probe'});
  assert.equal(probe.sharedTab,1,'yardımcı ortak sekme protokolünü bildirmedi');
  for(let i=0;i<rounds;i++){
   const opened=await send({op:'open',url:'hafize-test:sehir-arama'});
   assert.equal(opened.mode,'remote-interactive',opened.error);
   assert.equal(opened.controller,'agent');
   const id=opened.id,original=page;
   const nonce=await page.evaluate(()=>window.sample.nonce);
   let view={generation:opened.generation,revision:null,elements:[]};
   const command=(action)=>({op:'agent',id,generation:view.generation,revision:view.revision??null,actionId:randomUUID(),expires:Date.now()+12000,action});
   const agent=async action=>{const body=command(action);return {r:await timed(timings.agent,body),body};};
   const ref=name=>view.elements.find(e=>e.name===name)?.ref;

   // 1. Hafize reads the page and types "Ankara". It does not submit.
   view=(await agent({kind:'observe'})).r;
   assert.equal(view.status,'observed',view.error);
   const typed=await agent({kind:'type',ref:ref('Şehir'),text:'Ankara'});
   view=typed.r;
   assert.equal(view.status,'field_changed',view.error);
   assert.equal(view.elements.find(e=>e.name==='Şehir').value,'Ankara');
   assert.equal(await page.evaluate(()=>window.sample.count),0);
   if(i===0){
    // A replay returns the same receipt and does not type twice.
    assert.equal((await send(typed.body)).status,'field_changed');
    assert.equal(await page.locator('input').inputValue(),'Ankara');
    // Another browser scope cannot reach this session.
    assert.equal((await send(command({kind:'observe'}),'b'.repeat(64))).error,'BROWSER_SESSION_EXPIRED');
   }
   // Hafize has its next steps ready, based on what it saw.
   const pendingType=command({kind:'type',ref:ref('Şehir'),text:'Ankara'});
   const pendingSubmit=command({kind:'submit',ref:ref('Ara'),approval:null});

   // 2. The person takes control. Pending agent commands lose their authority.
   const took=await timed(timings.take,{op:'control',id,kind:'take'});
   assert.equal(took.controller,'user',took.error);
   assert.equal(took.generation,view.generation+1);
   assert.equal((await send(pendingType)).error,'BROWSER_CONTROL_CHANGED');
   assert.equal((await send(pendingSubmit)).error,'BROWSER_CONTROL_CHANGED');

   // 3. The person edits the same tab with mouse and keyboard.
   const user=action=>timed(timings.input,{op:'input',id,action});
   let frame=await user({kind:'click',...await center('input')});
   assert.equal(frame.controller,'user',frame.error);
   await user({kind:'key',key:'End'});
   for(let k=0;k<'Ankara'.length;k++)await user({kind:'key',key:'Backspace'});
   frame=await user({kind:'text',text:'Eskişehir'});
   assert.equal(frame.id,id,frame.error);
   await user({kind:'key',key:'Tab'});
   frame=await user({kind:'key',key:'ArrowDown'});
   assert.equal(await page.locator('input').inputValue(),'Eskişehir');
   assert.equal(await page.locator('select').inputValue(),'Otel');
   assert.equal(await page.evaluate(()=>window.sample.count),0);
   // Hafize cannot act while the person has control, even with the new generation.
   assert.equal((await send({...pendingType,generation:took.generation,actionId:randomUUID(),expires:Date.now()+12000})).error,'BROWSER_CONTROL_CHANGED');

   // 4. Give back. Hafize's old view is stale; it must read the page again.
   const back=await timed(timings.return,{op:'control',id,kind:'return'});
   assert.equal(back.controller,'agent',back.error);
   assert.equal((await send({...pendingType,generation:back.generation,actionId:randomUUID(),expires:Date.now()+12000})).error,'BROWSER_STALE_DOCUMENT');
   view={generation:back.generation,revision:null,elements:[]};
   view=(await agent({kind:'observe'})).r;
   assert.equal(view.elements.find(e=>e.name==='Şehir').value,'Eskişehir');
   assert.equal(view.elements.find(e=>e.name==='Filtre').value,'Otel');

   // 5. Submitting needs the owner's approval, bound to this revision.
   const ask=(await agent({kind:'submit',ref:ref('Ara'),approval:null})).r;
   assert.equal(ask.status,'approval_required',ask.error);
   assert.deepEqual(ask.approval.target.fields,[{name:'Şehir',value:'Eskişehir'},{name:'Filtre',value:'Otel'}]);
   assert.equal(await page.evaluate(()=>window.sample.count),0);
   if(i===0)assert.equal((await agent({kind:'submit',ref:ref('Ara'),approval:ask.approval.id})).r.error,'BROWSER_APPROVAL_PENDING');
   const ok=await send({op:'control',id,kind:'approve',approval:ask.approval.id});
   assert.equal(ok.approval?.granted,true,ok.error);
   const sent=await agent({kind:'submit',ref:ref('Ara'),approval:ask.approval.id});
   assert.equal(sent.r.status,'submitted',sent.r.error);
   assert.ok(sent.r.headings.includes('Sonuçlar · Eskişehir · Otel'),JSON.stringify(sent.r.headings));
   // A replay returns the receipt; the site sees one submission.
   if(i===0)assert.equal((await send(sent.body)).status,'submitted');
   assert.deepEqual(await page.evaluate(()=>window.sample),{nonce,count:1});
   assert.equal(page,original);
   assert.equal(opens,i+1);
   assert.equal((await send({op:'frame',id})).id,id);
   assert.equal((await send({op:'close',id})).closed,true);
   assert.ok(page.isClosed());
  }
  const m=Object.entries(timings).map(([k,v])=>k+' '+pick(v,.5)+'/'+pick(v,.95)).join(', ');
  return rounds+' tur, aynı sayfa nesnesi, tek gönderim; p50/p95 ms '+m+'; yanıt baytı/tur '+Math.round(bytes/rounds);
 }finally{await manager.dispose();await server.close();}
}
