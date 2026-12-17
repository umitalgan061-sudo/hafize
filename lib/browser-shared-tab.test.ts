import {describe,it,expect,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {control,validateAgent,makeShared,receipt,SHARED_FIXTURE} from '../browser-worker/shared-tab.mjs';
import {createSessionManager} from '../browser-worker/session.mjs';
const a='a'.repeat(64);
const shared=()=>makeShared({id:randomUUID()});
const agent=(over:Record<string,unknown>={})=>({op:'agent',id:randomUUID(),generation:1,revision:'0'.repeat(24),actionId:randomUUID(),expires:Date.now()+5000,action:{kind:'click',ref:'e2'},...over});
const code=(f:()=>unknown)=>{try{f();return 'ok';}catch(e){return (e as {code:string}).code;}};

describe('shared tab control',()=>{
 it('take always wins and bumps the generation; return and approval are bound',()=>{
  const s=shared();
  expect(code(()=>control(s,{op:'control',id:s.id,kind:'return'},Date.now))).toBe('BROWSER_CONTROL_CHANGED');
  expect(control(s,{op:'control',id:s.id,kind:'take'},Date.now)).toMatchObject({controller:'user',generation:2});
  s.approval={id:randomUUID(),generation:2,until:Date.now()+1000,granted:false};
  expect(control(s,{op:'control',id:s.id,kind:'return'},Date.now)).toMatchObject({controller:'agent',generation:3,approval:null});
  expect(s.revision).toBeNull();
  s.approval={id:randomUUID(),generation:3,until:Date.now()+1000,granted:false,target:{name:'Ara',fields:[]}};
  expect(code(()=>control(s,{op:'control',id:s.id,kind:'approve',approval:randomUUID()},Date.now))).toBe('BROWSER_APPROVAL_EXPIRED');
  expect(code(()=>control(s,{op:'control',id:s.id,kind:'approve',approval:s.approval.id},()=>Date.now()+5000))).toBe('BROWSER_APPROVAL_EXPIRED');
  expect(control(s,{op:'control',id:s.id,kind:'approve',approval:s.approval.id},Date.now).approval.granted).toBe(true);
  expect(code(()=>control(s,{op:'control',id:s.id,kind:'take',extra:1},Date.now))).toBe('BROWSER_REQUEST_INVALID');
 });
 it('accepts only narrow, short-lived agent commands',()=>{
  const now=Date.now();
  expect(code(()=>validateAgent(agent(),now))).toBe('ok');
  expect(code(()=>validateAgent(agent({expires:now-1}),now))).toBe('BROWSER_COMMAND_EXPIRED');
  expect(code(()=>validateAgent(agent({expires:now+60000}),now))).toBe('BROWSER_REQUEST_INVALID');
  expect(code(()=>validateAgent(agent({revision:null}),now))).toBe('BROWSER_STALE_DOCUMENT');
  expect(code(()=>validateAgent(agent({revision:null,action:{kind:'observe'}}),now))).toBe('ok');
  for(const action of [{kind:'evaluate',code:'1'},{kind:'click',ref:'#ara'},{kind:'click',ref:'e1',x:5},{kind:'type',ref:'e1',text:'a\nb'},{kind:'navigate',url:'http://example.com/'},{kind:'navigate',url:'https://127.0.0.1/'},{kind:'navigate',url:'https://localhost/'},{kind:'navigate',url:'https://router.lan/'},{kind:'navigate',url:'https://example.com:8443/'},{kind:'navigate',url:'https://u:p@example.com/'},{kind:'navigate',url:'https://[::1]/'},{kind:'scroll',direction:'left'},{kind:'submit',ref:'e1'}])
   expect(code(()=>validateAgent(agent({action}),now))).toBe('BROWSER_REQUEST_INVALID');
  expect(code(()=>validateAgent({...agent(),selector:'x'},now))).toBe('BROWSER_REQUEST_INVALID');
  // Shape only: whether a tab may leave its page is decided per session (general web flag).
  for(const action of [{kind:'navigate',url:'https://example.com/'},{kind:'scroll',direction:'down'},{kind:'back'}])expect(code(()=>validateAgent(agent({action}),now))).toBe('ok');
 });
 it('replays a receipt only for the identical command',()=>{
  const s=shared(),body=agent();
  expect(receipt(s,body)).toBeNull();
  s.receipts.set(body.actionId,{key:JSON.stringify(body),result:{status:'submitted'}});
  expect(receipt(s,body)).toEqual({status:'submitted'});
  expect(code(()=>receipt(s,{...body,generation:2}))).toBe('BROWSER_REQUEST_INVALID');
 });
});

describe('shared tab in the session manager',()=>{
 const fake=()=>{
  let release=()=>{};
  const page={
   send:vi.fn(async(m:string)=>m==='Page.captureScreenshot'?{data:'/9j/AAAA'}:{}),
   close:vi.fn(async()=>{}),
   evaluate:vi.fn(async(e:string)=>e==='location.href'?'about:blank':e.includes('function observePage')?await new Promise(r=>{release=()=>r({title:'t',headings:[],elements:[],sensitive:false,origin:1});}):undefined),
  };
  return {page,browser:{openPage:vi.fn(async()=>page)},release:()=>release()};
 };
 it('opens the test page only when enabled, and keeps the cloud target rule',async()=>{
  const f=fake();
  await expect(createSessionManager({browser:f.browser}).execute(a,{op:'open',url:SHARED_FIXTURE})).rejects.toMatchObject({code:'BROWSER_TARGET_NOT_ALLOWED'});
  expect(f.browser.openPage).not.toHaveBeenCalled();
  const m=createSessionManager({browser:f.browser,allowExercise:true,allowKeyboard:true,pause:async()=>{}});
  const frame=await m.execute(a,{op:'open',url:SHARED_FIXTURE});
  expect(frame).toMatchObject({url:SHARED_FIXTURE,controller:'agent',generation:1,approval:null});
  await expect(m.execute(a,{op:'input',id:frame.id,action:{kind:'click',x:1,y:1}})).rejects.toMatchObject({code:'BROWSER_CONTROL_CHANGED'});
  await m.dispose();
 });
 it('answers "take" while a Hafize step is still running, and that step then fails',async()=>{
  const f=fake();
  const m=createSessionManager({browser:f.browser,allowExercise:true,allowKeyboard:true,pause:async()=>{}});
  const frame=await m.execute(a,{op:'open',url:SHARED_FIXTURE});
  const running=m.execute(a,{op:'agent',id:frame.id,generation:1,revision:null,actionId:randomUUID(),expires:Date.now()+10000,action:{kind:'observe'}});
  await vi.waitFor(()=>expect(m.snapshot().state).toBe('working'));
  await expect(m.execute(a,{op:'control',id:frame.id,kind:'take'})).resolves.toMatchObject({controller:'user',generation:2});
  await expect(m.execute(a,{op:'control',id:frame.id,kind:'return'})).rejects.toMatchObject({code:'BROWSER_BUSY'});
  f.release();
  await expect(running).rejects.toMatchObject({code:'BROWSER_CONTROL_CHANGED'});
  await expect(m.execute(a,{op:'control',id:frame.id,kind:'take'},'c'.repeat(64))).rejects.toMatchObject({code:'BROWSER_SESSION_EXPIRED'});
  await m.dispose();
 });
});
