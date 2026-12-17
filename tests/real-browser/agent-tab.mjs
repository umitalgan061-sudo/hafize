import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createLocalBrowserServer} from '../../browser-worker/local-server.mjs';
import {runAgent,userChanges} from '../../public/typed/browser-agent-driver.ts';
import {decideBrowserStep} from '../../lib/browser-agent-step.ts';

// The model-driven loop on one real Chromium tab. Everything here is the code
// that runs in production (panel loop, server request/decision checks, local
// companion, worker), except the language model itself: CI has no model key,
// so a small scripted policy answers in the same tool-call format. The report
// says so. The person's edits go through the same input operation as the panel.
const tool=(args)=>({id:'t',model:'betikli-politika',choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'c',type:'function',function:{name:'browser_step',arguments:JSON.stringify(args)}}]}}]});
// Reads only what the model reads: the request the panel built.
function scripted(payload){
 const text=payload.messages[1].content;
 const page=JSON.parse(text.slice(text.indexOf('```json\n')+8,text.lastIndexOf('\n```')));
 const changed=name=>new RegExp('^- '+name+': ','m').test(text);
 const el=name=>page.elements.find(e=>e.name===name);
 const sent=/submit Ara → gönderildi/.test(text);
 if(sent)return tool({kind:'done',message:page.headings.join(' · '),why:'Sonuç başlığı görünüyor.'});
 if(!el('Şehir').value)return tool({kind:'type',ref:el('Şehir').ref,text:'Ankara',why:'Hedefte Ankara geçiyor.'});
 if(el('Filtre').value!=='Otel'&&!changed('Filtre'))return tool({kind:'select',ref:el('Filtre').ref,option:'Otel',why:'Hedef otel araması.'});
 return tool({kind:'submit',ref:el('Ara').ref,why:'Alanlar hazır.'});
}

export async function verifyAgentTab(browser,adapter){
 const scope='2'.repeat(64),pairingCode='c'.repeat(64);
 let page,opens=0;
 const manager=createSessionManager({allowExercise:true,allowKeyboard:true,browser:{async openPage(){opens++;page=await browser.newPage({viewport:{width:1100,height:800}});return adapter(page);}}});
 const server=createLocalBrowserServer({manager,pairingCode,port:0,requestLimit:500});
 const url=await server.start()+'/v1/local';
 const send=async body=>{const r=await fetch(url,{method:'POST',headers:{Origin:'https://hafize-free.onrender.com',Authorization:'Bearer '+pairingCode,'X-Browser-Scope':scope,'Content-Type':'application/json'},body:JSON.stringify(body)});return r.json();};
 const fail=r=>{if(r.error)throw Object.assign(Error(r.error),{code:r.error});return r;};
 const center=async selector=>{const b=await page.locator(selector).boundingBox();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)};};
 try{
  const opened=fail(await send({op:'open',url:'hafize-test:sehir-arama'}));
  const id=opened.id,original=page,nonce=await page.evaluate(()=>window.sample.nonce);
  let cur={generation:opened.generation,revision:null};
  const agent=async action=>{const r=fail(await send({op:'agent',id,generation:cur.generation,revision:action.kind==='observe'?null:cur.revision,actionId:randomUUID(),expires:Date.now()+12000,action}));cur=r;return r;};
  const decisions=[],modelTimes=[];let interrupt=null;
  const deps={
   signal:new AbortController().signal,
   observe:()=>agent({kind:'observe'}),
   act:a=>agent(a),
   approve:async(asked,ref)=>{fail(await send({op:'control',id,kind:'approve',approval:asked.approval.id}));return agent({kind:'submit',ref,approval:asked.approval.id});},
   decide:async request=>{
    const r=await decideBrowserStep(request,{complete:async p=>scripted(p),signal:new AbortController().signal});
    decisions.push(r.decision.kind);modelTimes.push(r.modelMs);
    if(interrupt){const run=interrupt;interrupt=null;await run();}
    return r;
   },
   state:()=>{},log:()=>{}
  };
  const state={goal:'Canlı sekmede Ankara için otel ara',steps:0,history:[]};

  // 1. Hafize reads, types Ankara; while it chooses the next step the person takes control.
  let took;
  interrupt=null;
  const firstDecide=deps.decide;let calls=0;
  deps.decide=async request=>{calls++;if(calls===2)interrupt=async()=>{took=fail(await send({op:'control',id,kind:'take'}));};return firstDecide(request);};
  await assert.rejects(runAgent(state,deps),e=>e.code==='BROWSER_CONTROL_CHANGED');
  assert.equal(took.controller,'user');
  assert.deepEqual(decisions,['type','select']);
  assert.equal(await page.locator('input').inputValue(),'Ankara');
  assert.equal(await page.locator('select').inputValue(),'Tümü','devirden sonra Hafize’nin seçimi uygulanmamalıydı');

  // 2. The person changes the city and picks Müze in the same tab.
  const user=action=>send({op:'input',id,action});
  fail(await user({kind:'click',...await center('input')}));
  fail(await user({kind:'key',key:'End'}));
  for(let k=0;k<'Ankara'.length;k++)fail(await user({kind:'key',key:'Backspace'}));
  fail(await user({kind:'text',text:'Eskişehir'}));
  fail(await user({kind:'key',key:'Tab'}));
  fail(await user({kind:'key',key:'ArrowDown'}));
  fail(await user({kind:'key',key:'ArrowDown'}));
  assert.equal(await page.locator('select').inputValue(),'Müze');

  // 3. Give back. Hafize reads the page again and sees exactly what changed.
  const back=fail(await send({op:'control',id,kind:'return'}));
  cur={generation:back.generation,revision:null};
  const now=await agent({kind:'observe'});
  const changes=userChanges(state.last,now);
  assert.deepEqual(changes,[{name:'Şehir',from:'Ankara',to:'Eskişehir'},{name:'Filtre',from:'Tümü',to:'Müze'}]);
  // A model that tried to restore its own plan is refused by the server check, on this real reading.
  const overwrite=await decideBrowserStep({goal:state.goal,step:state.steps,page:{title:now.title,headings:now.headings,elements:now.elements.map(({ref,role,name,value,options,submits})=>({ref,role,name,...(value!==undefined?{value}:{}),...(options?{options}:{}),...(submits?{submits}:{})}))},changes,history:state.history},{complete:async()=>tool({kind:'type',ref:now.elements.find(e=>e.name==='Şehir').ref,text:'Ankara',why:''}),signal:new AbortController().signal});
  assert.equal(overwrite.decision.code,'BROWSER_AGENT_USER_FIELD_LOCKED');

  // 4. Hafize continues in the same tab: asks before sending, sends once, verifies the heading.
  deps.decide=firstDecide;decisions.length=0;
  const result=await runAgent(state,deps,changes);
  assert.equal(result.outcome,'done',result.message);
  assert.deepEqual(decisions,['submit','done']);
  assert.ok(result.message.includes('Sonuçlar · Eskişehir · Müze'),result.message);
  assert.deepEqual(await page.evaluate(()=>window.sample),{nonce,count:1});
  assert.equal(page,original);assert.equal(opens,1);assert.equal(cur.id,id);
  assert.ok(state.steps<=8);
  fail(await send({op:'close',id}));
  return `betikli politika (LLM değil) + gerçek doğrulayıcı + gerçek Chromium: ${state.steps} adım, devirde 2 değişiklik algılandı, üzerine yazma reddedildi, tek gönderim, aynı sekme`;
 }finally{await manager.dispose();await server.close();}
}
