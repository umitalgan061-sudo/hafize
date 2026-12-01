import {describe,it,expect} from 'vitest';
import {compactGitHubRound,isExplicitContextLimit} from './agent-context-resilience.ts';
const sha='a'.repeat(40);
const read=(id:string,path:string)=>[
 {role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name:'github_read_file',arguments:JSON.stringify({repository:'owner/game',path,ref:sha})}}]},
 {role:'tool',name:'github_read_file',tool_call_id:id,content:JSON.stringify({ok:true,value:{repository:'owner/game',path,ref:sha,sha,content:'x'.repeat(6000),truncated:false}})}
];
describe('bounded GitHub model context',()=>{
 it('keeps every tool protocol row, current read, authority and mutations unchanged',()=>{
  const initial={role:'system',content:'Original safety instructions'};
  const user={role:'user',content:'Fix game'};
  const mutation=[{role:'assistant',content:'',tool_calls:[{id:'w',type:'function',function:{name:'github_develop',arguments:'{}'}}]},{role:'tool',name:'github_develop',tool_call_id:'w',content:JSON.stringify({ok:true,value:{commitSha:sha}})}];
  const payload={messages:[initial,user,...read('a','a.js'),...read('b','b.js'),...mutation,...read('c','c.js')],tools:[{function:{name:'github_read_file'}}],max_tokens:6144};
  const original=JSON.stringify(payload);
  const result=compactGitHubRound(payload,{targetBytes:100,keepRecent:0});
  expect(result.evicted).toBe(2);expect(result.after).toBeLessThan(result.before);
  expect(result.payload.messages).toHaveLength(payload.messages.length);
  expect(result.payload.messages.slice(0,3)).toEqual(payload.messages.slice(0,3));
  expect(result.payload.messages.slice(-4)).toEqual(payload.messages.slice(-4));
  expect(JSON.parse(result.payload.messages[3]!.content).value).toMatchObject({sha,path:'a.js',contentOmitted:true});
  expect(JSON.parse(result.payload.messages[3]!.content).value.content).toBeUndefined();
  expect(result.payload.tools).toBe(payload.tools);expect(JSON.stringify(payload)).toBe(original);
 });
 it('does not change small or malformed requests',()=>{
  const p={messages:read('a','a.js')};expect(compactGitHubRound(p).payload).toBe(p);
  const q={messages:[{role:'tool',name:'github_read_file',content:'invalid'},{role:'assistant',tool_calls:[]}]};
  expect(compactGitHubRound(q,{targetBytes:0}).evicted).toBe(0);
 });
 it('only retries explicit context errors',()=>{
  expect(isExplicitContextLimit({status:400,detail:'{"error":{"code":"context_length_exceeded"}}'})).toBe(true);
  for(const code of ['invalid_request_error','content_policy_violation','invalid_tool_calls','unknown_parameter'])expect(isExplicitContextLimit({status:400,detail:JSON.stringify({error:{code}})})).toBe(false);
  expect(isExplicitContextLimit({status:403,detail:'{"error":{"code":"context_length_exceeded"}}'})).toBe(false);
 });
});
