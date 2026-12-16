// End-to-end: the tool-round budget follows the work mode. A simulated model that asks for a tool on
// every round is stopped after a few rounds on a single lookup, while a deep research request keeps
// the long budget. Either way the user still gets one final answer written without tools.
// The model provider is simulated in-process: no real key or quota is used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {pathToFileURL} from 'node:url';

const dir=await mkdtemp(join(tmpdir(),'hafize-adaptive-'));
const preload=join(dir,'looping-provider.mjs'),log=join(dir,'requests.jsonl');
await writeFile(preload,`
import {appendFileSync} from 'node:fs';
let n=0;
globalThis.fetch=async(input,init={})=>{
  const url=String(input instanceof Request?input.url:input);
  if(!url.startsWith('https://integrate.api.nvidia.com/'))throw new TypeError('network blocked in test');
  if(/\\/models$/.test(url))return Response.json({data:[]});
  let body={};try{body=JSON.parse(typeof init.body==='string'?init.body:'{}');}catch{}
  const last=[...(body.messages||[])].reverse().find(m=>m.role==='user');
  const tools=Array.isArray(body.tools)?body.tools.map(t=>t.function?.name):[];
  appendFileSync(${JSON.stringify(log)},JSON.stringify({user:typeof last?.content==='string'?last.content:'',tools:tools.length})+'\\n');
  n+=1;
  if(tools.includes('runtime_status')){
    const call={id:'call_'+n,type:'function',function:{name:'runtime_status',arguments:JSON.stringify({detail:'round '+n})}};
    if(body.stream)return new Response('data: '+JSON.stringify({choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,...call}]}}]})+'\\n\\ndata: '+JSON.stringify({choices:[{index:0,delta:{},finish_reason:'tool_calls'}]})+'\\n\\ndata: [DONE]\\n\\n',{status:200,headers:{'content-type':'text/event-stream'}});
    return Response.json({choices:[{index:0,message:{role:'assistant',content:null,tool_calls:[call]},finish_reason:'tool_calls'}]});
  }
  const text='Son yanit hazir';
  if(body.stream)return new Response('data: '+JSON.stringify({choices:[{index:0,delta:{content:text}}]})+'\\n\\ndata: [DONE]\\n\\n',{status:200,headers:{'content-type':'text/event-stream'}});
  return Response.json({choices:[{index:0,message:{role:'assistant',content:text},finish_reason:'stop'}]});
};`);
let child,closed,output='';
try{
  const reservation=createServer();await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve)});
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const env={PATH:process.env.PATH||'',HOME:dir,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),HAFIZE_AUTH_REQUIRED:'false',HAFIZE_DATA_DIR:join(dir,'data'),HAFIZE_WORKSPACE_DIR:join(dir,'workspace'),HAFIZE_DAILY_IMPROVEMENT:'false',NVIDIA_API_KEY:'nvapi-test-key',HAFIZE_AGENT_TOOL_ROUNDS:'14'};
  child=spawn(process.execPath,['--import',pathToFileURL(preload).href,'--import','./lib/production-guard.ts','server.ts'],{env,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',d=>{output=(output+d).slice(-8000)});child.stderr.on('data',d=>{output=(output+d).slice(-8000)});
  closed=new Promise(resolve=>child.once('close',resolve));
  const base='http://127.0.0.1:'+port,deadline=Date.now()+30_000;
  for(;;){try{if((await fetch(base+'/api/health/live',{signal:AbortSignal.timeout(1000)})).ok)break;}catch{} if(Date.now()>deadline)throw Error('startup failed\n'+output); await new Promise(r=>setTimeout(r,250));}
  const run=async(content)=>{
    const r=await fetch(base+'/api/agent/run',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:'nvidia/nemotron-3.5-bolt-e4b',messages:[{role:'user',content}],max_tokens:512,agentTurnId:'adaptive-'+Date.now()+Math.random().toString(16).slice(2)}),signal:AbortSignal.timeout(180_000)});
    const text=await r.text();assert.equal(r.status,200,text.slice(0,300));
    const rows=(await readFile(log,'utf8')).trim().split('\n').map(line=>JSON.parse(line)).filter(row=>row.user===content);
    return {text,toolRounds:rows.filter(row=>row.tools>0).length,final:rows.filter(row=>row.tools===0).length};
  };
  const lookup=await run('Yarın Ankara için hava durumunu söyler misin');
  const deep=await run('Türkiye yenilenebilir enerji piyasası hakkında kaynaklı, detaylı ve kapsamlı bir araştırma raporu hazırla');
  console.log('lookup',{toolRounds:lookup.toolRounds,final:lookup.final},'deep',{toolRounds:deep.toolRounds,final:deep.final});
  assert.ok(lookup.toolRounds>=1&&lookup.toolRounds<=8,'a single lookup stops within the standard budget of 8 rounds, got '+lookup.toolRounds);
  assert.ok(deep.toolRounds>8,'deep research keeps the long budget, got '+deep.toolRounds);
  for(const result of [lookup,deep]){assert.ok(result.final>=1,'the user still gets a final answer written without tools');assert.match(result.text,/Son yanit hazir/);}
  console.log('Adaptive rounds: lookup '+lookup.toolRounds+' tool rounds, deep research '+deep.toolRounds);
}finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([closed,new Promise(r=>setTimeout(r,5000))]);}
  await rm(dir,{recursive:true,force:true});
}
