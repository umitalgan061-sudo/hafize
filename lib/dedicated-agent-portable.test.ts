import {describe,it,expect} from 'vitest';
import {portableAgentInput,portableAgentOutput} from './dedicated-agent-portable.ts';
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
