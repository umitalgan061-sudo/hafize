// End-to-end: NVIDIA and Groq fail at the same time. The real server entry point runs with every
// provider simulated in-process by a fetch preload, so no real API key or free quota is used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {pathToFileURL} from 'node:url';

const dir=await mkdtemp(join(tmpdir(),'hafize-provider-outage-'));
const modeFile=join(dir,'mode'),callsFile=join(dir,'calls.json');
const preload=join(dir,'mock-providers.mjs');
await writeFile(modeFile,'down');
await writeFile(preload,`
import {readFileSync,writeFileSync} from 'node:fs';
const calls={nvidia:0,groq:0,openrouter:0,other:[]};
const save=()=>writeFileSync(${JSON.stringify(callsFile)},JSON.stringify(calls));
const sse=text=>new Response('data: '+JSON.stringify({choices:[{index:0,delta:{content:text}}]})+'\\n\\ndata: [DONE]\\n\\n',{status:200,headers:{'content-type':'text/event-stream'}});
const json=text=>Response.json({choices:[{index:0,message:{role:'assistant',content:text},finish_reason:'stop'}]});
globalThis.fetch=async(input,init={})=>{
  const url=String(input instanceof Request?input.url:input);
  const down=readFileSync(${JSON.stringify(modeFile)},'utf8')==='down';
  const stream=/"stream":true/.test(typeof init.body==='string'?init.body:'');
  if(url.startsWith('https://api.groq.com/')){calls.groq++;save();return down?Response.json({error:{message:'rate limited'}},{status:429,headers:{'retry-after':'30'}}):stream?sse('Groq canli yanit'):json('Groq canli yanit');}
  if(url.startsWith('https://integrate.api.nvidia.com/')){calls.nvidia++;save();if(down)return new Response('upstream unavailable',{status:503});if(/\\/models$/.test(url))return Response.json({data:[]});return stream?sse('NVIDIA canli yanit'):json('NVIDIA canli yanit');}
  if(url.startsWith('https://openrouter.ai/')){calls.openrouter++;save();return new Response('not configured',{status:401});}
  calls.other.push(url.slice(0,80));save();throw new TypeError('network blocked in test');
};`);
let child,closed,output='';
try{
  const reservation=createServer();await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve)});
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const env={PATH:process.env.PATH||'',HOME:dir,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),HAFIZE_AUTH_REQUIRED:'false',HAFIZE_DATA_DIR:join(dir,'data'),HAFIZE_WORKSPACE_DIR:join(dir,'workspace'),HAFIZE_DAILY_IMPROVEMENT:'false',NVIDIA_API_KEY:'nvapi-test-not-real',GROQ_API_KEY:'gsk-test-not-real'};
  child=spawn(process.execPath,['--import',pathToFileURL(preload).href,'--import','./lib/production-guard.ts','server.ts'],{env,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',d=>{output=(output+d).slice(-8000)});child.stderr.on('data',d=>{output=(output+d).slice(-8000)});
  closed=new Promise(resolve=>child.once('close',resolve));
  const base='http://127.0.0.1:'+port,deadline=Date.now()+30_000;
  for(;;){try{if((await fetch(base+'/api/health/live',{signal:AbortSignal.timeout(1000)})).ok)break;}catch{} if(Date.now()>deadline)throw Error('startup failed\n'+output); await new Promise(r=>setTimeout(r,250));}
  const calls=async()=>{try{return JSON.parse(await readFile(callsFile,'utf8'))}catch{return {nvidia:0,groq:0,openrouter:0,other:[]}}};
  const send=(ep)=>fetch(base+ep,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:'nvidia/nemotron-3.5-bolt-e4b',messages:[{role:'user',content:'Merhaba, bugün nasılsın?'}],max_tokens:512,...(ep==='/api/agent/run'?{agentTurnId:'outage-'+Date.now()}:{})}),signal:AbortSignal.timeout(170_000)});
  const fabricated=/canli yanit/;

  // 1. Both providers down: an honest error, no invented answer.
  const first=await send('/api/chat');const firstText=await first.text();
  assert.equal(first.status,503,firstText);
  assert.deepEqual(JSON.parse(firstText).error,'NVIDIA_CHAT_ERROR');
  const afterFirst=await calls();
  assert.equal(afterFirst.groq,1,'Groq is asked once before NVIDIA');
  assert.ok(afterFirst.nvidia>=1,'NVIDIA is asked after Groq fails');
  assert.deepEqual(afterFirst.other,[],'no other network call: '+afterFirst.other.join(', '));

  // 2. The next message during the same outage probes at most two NVIDIA models and skips Groq,
  //    which asked for 30 seconds of quiet.
  const second=await send('/api/chat');const secondText=await second.text();
  assert.equal(second.status,503,secondText);assert.doesNotMatch(secondText,fabricated);
  const afterSecond=await calls();
  assert.equal(afterSecond.groq,1,'Groq retry-after is honoured');
  assert.ok(afterSecond.nvidia-afterFirst.nvidia<=2,'outage probe spent '+(afterSecond.nvidia-afterFirst.nvidia)+' NVIDIA calls');

  // 3. The tool-using agent path also reports the outage instead of a made-up answer.
  const agent=await send('/api/agent/run');const agentText=await agent.text();
  assert.ok(agent.status>=500,'agent status '+agent.status);
  assert.doesNotMatch(agentText,fabricated);
  const afterAgent=await calls();
  assert.ok(afterAgent.nvidia-afterSecond.nvidia<=4,'agent outage spent '+(afterAgent.nvidia-afterSecond.nvidia)+' NVIDIA calls');

  // 4. Recovery: the same server answers again with the provider's real text.
  await writeFile(modeFile,'up');
  const up=await send('/api/chat');const upText=await up.text();
  assert.equal(up.status,200,upText);assert.match(upText,/NVIDIA canli yanit/);
  const agentUp=await send('/api/agent/run');const agentUpText=await agentUp.text();
  assert.equal(agentUp.status,200,agentUpText.slice(0,300));assert.match(agentUpText,/NVIDIA canli yanit/);
  const total=await calls();
  console.log('NVIDIA and Groq outage: honest 503, bounded retries ('+JSON.stringify({nvidia:total.nvidia,groq:total.groq})+'), recovery on the same server: PASS');
}finally{
  if(child&&!child.killed){child.kill('SIGTERM');await Promise.race([closed,new Promise(r=>setTimeout(()=>{child.kill('SIGKILL');r()},3000))]);}
  await rm(dir,{recursive:true,force:true});
}
