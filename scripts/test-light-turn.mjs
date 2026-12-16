// End-to-end: a plain greeting is answered without offering the agent's tool list to the model,
// so the request is smaller and the model cannot start a tool round it does not need. A request
// that needs a tool, and a short reply that leans on an earlier turn, still get the tools. A request
// whose tool is missing in this run carries a note so the answer never claims it ran.
// The model provider is simulated in-process and records each request: no real key or quota is used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {pathToFileURL} from 'node:url';

const dir=await mkdtemp(join(tmpdir(),'hafize-light-turn-'));
const preload=join(dir,'recording-provider.mjs'),log=join(dir,'requests.jsonl');
await writeFile(preload,`
import {appendFileSync} from 'node:fs';
globalThis.fetch=async(input,init={})=>{
  const url=String(input instanceof Request?input.url:input);
  if(!url.startsWith('https://integrate.api.nvidia.com/'))throw new TypeError('network blocked in test');
  if(/\\/models$/.test(url))return Response.json({data:[]});
  let body={};try{body=JSON.parse(typeof init.body==='string'?init.body:'{}');}catch{}
  const last=[...(body.messages||[])].reverse().find(m=>m.role==='user');
  appendFileSync(${JSON.stringify(log)},JSON.stringify({user:typeof last?.content==='string'?last.content:'',tools:Array.isArray(body.tools)?body.tools.length:0,toolNames:Array.isArray(body.tools)?body.tools.map(t=>t.function?.name):[],missingNote:(body.messages||[]).some(m=>m.role==='system'&&typeof m.content==='string'&&m.content.includes('bu oturumda kullanılamıyor')),bytes:String(init.body||'').length})+'\\n');
  const text='NVIDIA canli yanit';
  if(body.stream)return new Response('data: '+JSON.stringify({choices:[{index:0,delta:{content:text}}]})+'\\n\\ndata: [DONE]\\n\\n',{status:200,headers:{'content-type':'text/event-stream'}});
  return Response.json({choices:[{index:0,message:{role:'assistant',content:text},finish_reason:'stop'}]});
};`);
let child,closed,output='';
try{
  const reservation=createServer();await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve)});
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const env={PATH:process.env.PATH||'',HOME:dir,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),HAFIZE_AUTH_REQUIRED:'false',HAFIZE_DATA_DIR:join(dir,'data'),HAFIZE_WORKSPACE_DIR:join(dir,'workspace'),HAFIZE_DAILY_IMPROVEMENT:'false',NVIDIA_API_KEY:'nvapi-test-key'};
  child=spawn(process.execPath,['--import',pathToFileURL(preload).href,'--import','./lib/production-guard.ts','server.ts'],{env,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',d=>{output=(output+d).slice(-8000)});child.stderr.on('data',d=>{output=(output+d).slice(-8000)});
  closed=new Promise(resolve=>child.once('close',resolve));
  const base='http://127.0.0.1:'+port,deadline=Date.now()+30_000;
  for(;;){try{if((await fetch(base+'/api/health/live',{signal:AbortSignal.timeout(1000)})).ok)break;}catch{} if(Date.now()>deadline)throw Error('startup failed\n'+output); await new Promise(r=>setTimeout(r,250));}

  const run=async(messages)=>{
    const r=await fetch(base+'/api/agent/run',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:'nvidia/nemotron-3.5-bolt-e4b',messages,max_tokens:512,agentTurnId:'light-'+Date.now()+Math.random().toString(16).slice(2)}),signal:AbortSignal.timeout(120_000)});
    const text=await r.text();assert.equal(r.status,200,text.slice(0,300));assert.match(text,/NVIDIA canli yanit/);
    const rows=(await readFile(log,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
    return rows.filter(row=>row.user===messages.at(-1).content);
  };
  const greeting=await run([{role:'user',content:'Merhaba, nasılsın?'}]);
  const weather=await run([{role:'user',content:'Yarın Ankara için hava durumunu söyler misin'}]);
  const followUp=await run([{role:'user',content:'Hafize reposundaki testleri çalıştır'},{role:'assistant',content:'Testler çalıştı.'},{role:'user',content:'Harika, bir daha dene'}]);
  const mail=await run([{role:'user',content:"Gmail'deki son e-postamı okur musun"}]);
  console.log('greeting',greeting.map(({toolNames,...row})=>row),'weather',weather.map(({toolNames,...row})=>row),'follow-up',followUp.map(({toolNames,...row})=>row),'mail',mail.map(({toolNames,...row})=>row));
  assert.ok(greeting.length>=1&&greeting.every(row=>row.tools===0),'greeting must reach the model without tools');
  assert.ok(weather.length>=1&&weather[0].tools>0,'a tool request keeps its tools');
  assert.ok(followUp.length>=1&&followUp[0].tools>0,'a reply that leans on an earlier turn keeps its tools');
  // Phase 5: a request whose tool is missing in this run is told so, so the answer cannot pretend it ran.
  assert.ok(mail.length>=1&&!mail[0].toolNames.includes('gmail_read'),'the test server has no mail connector');
  assert.ok(mail[0].missingNote,'a request needing a missing tool carries the missing-tool note');
  assert.ok(weather[0].toolNames.includes('weather_forecast')&&!weather[0].missingNote,'an available tool gets no missing note');
  assert.ok(greeting.every(row=>!row.missingNote),'a greeting gets no missing note');
  console.log('Light turn: greeting answered without tools ('+greeting[0].bytes+' bytes vs '+weather[0].bytes+'); tool requests keep them');
}finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([closed,new Promise(r=>setTimeout(r,5000))]);}
  await rm(dir,{recursive:true,force:true});
}
