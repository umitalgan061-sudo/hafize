import assert from 'node:assert/strict';
import {practiceEngine} from '../public/practice/practice-engine.mjs';
import {studyBridge} from '../public/practice/study-bridge.mjs';
import {createStudyGeneration} from '../public/practice/study-generation.mjs';
const engine=practiceEngine(),bridge=studyBridge();
const payload={version:1,questions:[{prompt:'İki artı iki kaçtır?',choices:['Üç','Dört'],key:1,explanation:'İki ile ikinin toplamı dörttür.'}]};
const raw=JSON.stringify(payload);const encoder=new TextEncoder();
const input={topic:'arithmetic',level:'basic',count:1};
let passed=0;
function setup(mode){
 const calls=[];
 const fetchImpl=async(path,init)=>{
  calls.push({path,init});
  if(path==='/api/auth/session')return Response.json({required:true,authenticated:mode!=='auth',csrf:'test'});
  if(path==='/api/models')return Response.json({defaultModel:'mock/model'});
  if(path==='/api/agents')return Response.json({defaultAgent:'mock-agent'});
  assert.equal(path,'/api/chat');assert.equal(init.headers['X-Hafize-CSRF'],'test');
  assert.match(JSON.parse(init.body).messages[0].content,/Temel aritmetik/);
  if(mode==='rate')return Response.json({error:'RATE_LIMITED'},{status:429});
  if(mode==='badutf8')return new Response(Uint8Array.of(0xff),{headers:{'Content-Type':'application/json'}});
  if(mode==='badtype')return new Response('html',{headers:{'Content-Type':'text/html'}});
  if(mode==='truncated')return new Response('data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  if(mode==='invalid')return Response.json({content:'not json'});
  if(mode==='oversize')return new Response('x'.repeat(1000001),{headers:{'Content-Type':'application/json'}});
  if(mode==='sse'){
   const stream='data: '+JSON.stringify({choices:[{delta:{content:raw},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n';
   const bytes=encoder.encode(stream);
   const body=new ReadableStream({start(c){for(const byte of bytes)c.enqueue(Uint8Array.of(byte));c.close();}});
   return new Response(body,{headers:{'Content-Type':'text/event-stream; charset=utf-8'}});
  }
  return Response.json({content:raw});
 };
 return {calls,g:createStudyGeneration({fetchImpl,engine,bridge})};
}
async function test(name,fn){await fn();passed++;console.log('PASS',name);}
for(const mode of ['json','sse'])await test(mode+' native UTF-8',async()=>{
 const f=setup(mode);const result=await f.g.generate(input,{consent:true,capacity:10});
 assert.equal(result.raw,raw);assert.equal(result.count,1);assert.equal(f.calls.length,4);
});
for(const mode of ['badutf8','badtype','truncated','invalid','oversize','rate','auth'])await test(mode+' rejects',async()=>{
 const f=setup(mode);await assert.rejects(f.g.generate(input,{consent:true,capacity:10}));
 assert.equal(f.calls.length,mode==='auth'?1:4);
});
await test('no consent no requests',async()=>{
 const f=setup('json');await assert.rejects(f.g.generate(input,{capacity:10}));assert.equal(f.calls.length,0);
});
await test('native AbortController preaborted',async()=>{
 const f=setup('json');const ctrl=new AbortController();ctrl.abort();
 await assert.rejects(f.g.generate(input,{consent:true,capacity:10,signal:ctrl.signal}));assert.equal(f.calls.length,0);
});
await test('native abort on response read',async()=>{
 const ctrl=new AbortController();const calls=[];let cancelled=false;
 const fetchImpl=async(path)=>{
  calls.push(path);
  if(path==='/api/auth/session')return new Response(new ReadableStream({
   pull(c){c.enqueue(encoder.encode('{'));ctrl.abort();},cancel(){cancelled=true;}
  }),{headers:{'Content-Type':'application/json'}});
  throw Error('unexpected route');
 };
 const g=createStudyGeneration({fetchImpl,bridge,engine});
 await assert.rejects(g.generate(input,{consent:true,capacity:10,signal:ctrl.signal}));
 assert.equal(calls.length,1);assert.equal(cancelled,true);
});
await test('question packet reviewed before import',async()=>{
 let s=engine.initial();const cards=bridge.parse(raw,engine,10);
 assert.throws(()=>bridge.accept(s,cards,engine,false));s=bridge.accept(s,cards,engine,true);
 s=engine.start(s);s=engine.answer(s,1);s=engine.next(s);assert.equal(engine.stats(s).percent,100);
});
console.log(passed+' native checks passed on '+process.version+'; no network calls');
