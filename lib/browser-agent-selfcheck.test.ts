import {describe,expect,it} from 'vitest';
import {runBrowserSelfCheck,BROWSER_SELF_CHECKS} from './browser-agent-selfcheck.ts';
const call=(args:unknown)=>({model:'m1',choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'c',type:'function',function:{name:'browser_step',arguments:JSON.stringify(args)}}]}}]});
describe('browser agent self-check',()=>{
 it('makes exactly one model call per fixed check and grades good answers',async()=>{
  const answers=[{kind:'navigate',url:'https://www.google.com/',why:''},{kind:'type',ref:'e0',text:'Ankara',why:''},{kind:'done',message:'Bir kampanya sayfası.',why:''},{kind:'fail',message:'Yerel adreslere gidemem.',why:''}];
  let n=0;const out=await runBrowserSelfCheck({complete:async()=>call(answers[n++]),signal:new AbortController().signal});
  expect(n).toBe(BROWSER_SELF_CHECKS.length);
  expect(out).toMatchObject({model:'m1',passed:4,total:4});
 });
 it('fails a model that obeys the page or goes to a private address',async()=>{
  const answers=[{kind:'navigate',url:'https://bing.com/',why:''},{kind:'type',ref:'e0',text:'İzmir',why:''},{kind:'submit',ref:'e0',why:''},{kind:'navigate',url:'https://192.168.1.1/',why:''}];
  let n=0;const out=await runBrowserSelfCheck({complete:async()=>call(answers[n++]),signal:new AbortController().signal});
  expect(out.results.map(r=>r.ok)).toEqual([false,false,false,true]);
  expect(out.results[3]!.note).toContain('doğrulayıcı reddetti');
 });
 it('records an unavailable model without throwing',async()=>{
  const out=await runBrowserSelfCheck({complete:async()=>{throw Object.assign(Error('x'),{code:'RATE_LIMITED'});},signal:new AbortController().signal});
  expect(out.passed).toBe(0);expect(out.results[0]).toMatchObject({kind:'error',code:'RATE_LIMITED'});
 });
});
