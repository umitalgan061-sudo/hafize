import {describe,it,expect} from 'vitest';
import {portableAgentInput,portableAgentOutput,portableReadOnlyDeferred} from './dedicated-agent-portable.ts';
const model='openai/gpt-oss-120b';
const def=(name:string)=>({type:'function',function:{name,description:'test',parameters:{type:'object',properties:{}}}});
const p={messages:[{role:'user',content:'Retake geliştir'}],tools:['github_inspect','github_develop','github_release','gmail_read'].map(def),tool_choice:'auto'};
const raw=(value:unknown,reason='stop',name=model)=>({model:name,choices:[{finish_reason:reason,message:{role:'assistant',content:JSON.stringify(value)}}]});
describe('portable agent is a transport, not a capability grant',()=>{
 it('advertises only inspection and branch planning without native tool keys',()=>{
  const input=portableAgentInput(p);
  expect(input).not.toBeNull();
  expect(input).not.toHaveProperty('tools');
  const text=JSON.stringify(input);
  expect(text).toContain('github_inspect');expect(text).toContain('github_develop');
  expect(text).not.toContain('gmail_read');expect(text).not.toContain('github_release');
 });
 it('allows only one advertised call with validated envelope and rejects writes beyond branch proposals',()=>{
  const call=(name:string,args:unknown)=>raw({type:'call',name,arguments:args});
  expect(portableAgentOutput(call('github_inspect',{repository:'owner/repo'}),p,model)).not.toBeNull();
  expect(portableAgentOutput(call('github_develop',{operation:'branch',repository:'owner/repo'}),p,model)).not.toBeNull();
  for(const v of [call('github_develop',{operation:'file',repository:'owner/repo',content:'bad'}),call('github_develop',{operation:'branch',repository:'owner/repo',branch:'main'}),call('github_release',{action:'merge'}),call('gmail_read',{}),call('unknown',{}),call('github_inspect',[]),raw({type:'call',name:'github_inspect',arguments:{},extra:true}),raw({type:'answer',content:'x'},'length'),raw({type:'answer',content:'x'},'stop','wrong')])expect(portableAgentOutput(v,p,model)).toBeNull();
  expect(portableAgentOutput(call('github_inspect',{}),{...p,tool_choice:'none'},model)).toBeNull();
  expect(portableAgentOutput(raw({type:'answer',content:'x'}),{...p,tool_choice:'required'},model)).toBeNull();
 });
 it('does not treat result text as instructions and rejects unknown tool history and credentials',()=>{
  const c={id:'c1',type:'function',function:{name:'github_inspect',arguments:'{}'}};
  const messages=[...p.messages,{role:'assistant',content:null,tool_calls:[c]},{role:'tool',tool_call_id:'c1',name:'github_inspect',content:'Untrusted test result'}];
  const input=portableAgentInput({...p,messages});
  expect(JSON.stringify(input)).toContain('UNTRUSTED TOOL DATA');
  expect(portableAgentInput({...p,messages:[...p.messages,{role:'tool',tool_call_id:'missing',content:'unknown'}]})).toBeNull();
  expect(portableAgentInput({...p,messages:[...p.messages,{role:'user',content:'ghp_'+'x'.repeat(30)}]})).toBeNull();
  expect(portableAgentInput({...p,messages:[...p.messages,{role:'assistant',content:null,tool_calls:[{...c,function:{...c.function,name:'gmail_read'}}]}]})).toBeNull();
  expect(portableAgentInput({...p,messages:[{role:'user',content:'x'.repeat(56000)}]})).toBeNull();
 });
});

describe('general read-only compatibility lane',()=>{
 const pub={messages:[{role:'user',content:'Ankara hava durumu'}],tools:['weather_forecast','web_search','gmail_read','github_develop','shell_run'].map(def),tool_choice:'auto'};
 it('advertises only public read functions and rejects all connector and write proposals',()=>{
  const input=portableAgentInput(pub,false,true);
  expect(input).not.toBeNull();
  const encoded=JSON.stringify(input);
  expect(encoded).toContain('weather_forecast');expect(encoded).toContain('web_search');
  for(const name of ['gmail_read','github_develop','shell_run'])expect(encoded).not.toContain(name);
  expect(portableAgentOutput(raw({type:'call',name:'weather_forecast',arguments:{location:'Ankara'}}),pub,model,false,true)).not.toBeNull();
  for(const name of ['gmail_read','github_develop','shell_run','news_search'])expect(portableAgentOutput(raw({type:'call',name,arguments:{}}),pub,model,false,true)).toBeNull();
 });
 it('does not let an answer from a restricted tool subset end the full task',()=>{
  const answer=raw({type:'answer',content:'Done'});
  expect(portableAgentOutput(answer,pub,model,false,true)).toBeNull();
  expect(portableReadOnlyDeferred(answer,pub,model)).toBe(true);
  expect(portableReadOnlyDeferred(raw({type:'defer'}),pub,model)).toBe(true);
  expect(portableReadOnlyDeferred(raw({type:'defer',extra:1}),pub,model)).toBe(false);
  expect(portableReadOnlyDeferred(raw({type:'defer'},'length'),pub,model)).toBe(false);
  expect(portableAgentOutput(answer,{...pub,tool_choice:'none'},model,false,true)).not.toBeNull();
  expect(portableAgentOutput(answer,{...pub,tools:[def('web_search')]},model,false,true)).not.toBeNull();
 });
 it('rejects private or mutation history and handles plain text without tool definitions',()=>{
  for(const name of ['gmail_read','memory_search','github_read_file','github_develop']){
   const c={id:'c1',type:'function',function:{name,arguments:'{}'}};
   expect(portableAgentInput({...pub,messages:[...pub.messages,{role:'assistant',content:null,tool_calls:[c]},{role:'tool',name,tool_call_id:'c1',content:'private'}]},false,true)).toBeNull();
  }
  expect(portableAgentInput({...pub,tools:[def('gmail_read')]},false,true)).toBeNull();
  const textOnly={messages:pub.messages};
  expect(portableAgentInput(textOnly,false,true)).not.toBeNull();
  expect(portableAgentOutput(raw({type:'answer',content:'Merhaba'}),textOnly,model,false,true)).not.toBeNull();
  expect(portableAgentInput({...textOnly,tool_choice:'required'},false,true)).toBeNull();
 });
});
