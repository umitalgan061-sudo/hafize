import {describe,it,expect,vi} from 'vitest';
import {createRemoteBrowserClient} from './remote-browser-client.ts';
const owner={ownerId:'owner-private',sessionId:'session-private'};
const env={HAFIZE_BROWSER_WORKER_ORIGIN:'https://hafize-browser-worker.onrender.com',HAFIZE_BROWSER_WORKER_TOKEN:'a'.repeat(64)};
const frame={mode:'remote-interactive',id:'12345678-1234-1234-1234-123456789012',url:'https://kentrehberi.ankara.bel.tr/',width:1100,height:800,seq:1,image:'/9j/AAAA'};
describe('authenticated worker proxy',()=>{
 it('fails closed without a fixed trusted worker origin and does not contact an arbitrary URL',async()=>{
  const f=vi.fn();
  for(const config of [{},{...env,HAFIZE_BROWSER_WORKER_ORIGIN:'https://evil.example'}]){
   await expect(createRemoteBrowserClient(config,f).execute(owner,{op:'open',url:frame.url})).rejects.toMatchObject({code:'BROWSER_WORKER_NOT_CONFIGURED'});
  }
  expect(f).not.toHaveBeenCalled();
 });
 it('binds requests to hashed owner+session and refuses untrusted response fields',async()=>{
  const f=vi.fn(async()=>Response.json({...frame,ignored:'private'}));
  const client=createRemoteBrowserClient(env,f);
  expect(await client.execute(owner,{op:'open',url:frame.url})).toEqual(frame);
  const args=f.mock.calls[0] as unknown as [string,RequestInit];
  expect(args[0]).toBe(env.HAFIZE_BROWSER_WORKER_ORIGIN+'/v1/session');
  expect(args[1].redirect).toBe('error');
  const headers=new Headers(args[1].headers);
  expect(headers.get('x-browser-scope')).toMatch(/^[a-f0-9]{64}$/);
  expect(headers.get('x-browser-owner')).toMatch(/^[a-f0-9]{64}$/);
  expect(headers.get('x-browser-owner')).not.toBe(headers.get('x-browser-scope'));
  expect(JSON.stringify(args)).not.toContain(owner.ownerId);
  expect(JSON.stringify(args)).not.toContain(owner.sessionId);
  f.mockResolvedValueOnce(Response.json({...frame,url:'https://evil.example/'}));
  await expect(client.execute(owner,{op:'frame',id:frame.id})).rejects.toMatchObject({code:'BROWSER_TARGET_CHANGED'});
 });
});

it('preserves worker-specific transient and occupancy errors without exposing raw details',async()=>{
 for(const code of ['BROWSER_BUSY','BROWSER_STARTING','BROWSER_OCCUPIED','BROWSER_RECOVERING','BROWSER_OPERATION_TIMEOUT','BROWSER_COMMAND_TIMEOUT']){
  const f=vi.fn(async()=>Response.json({error:code,detail:'internal value'},{status:429}));
  await expect(createRemoteBrowserClient(env,f).execute(owner,{op:'open',url:frame.url})).rejects.toMatchObject({code,status:429});
 }
});

describe('worker health check',()=>{
 it('reports not configured without contacting anything',async()=>{
  const f=vi.fn();
  expect(await createRemoteBrowserClient({},f).health()).toEqual({configured:false,reachable:false});
  expect(f).not.toHaveBeenCalled();
 });
 it('reads only the public health address, without the token, and keeps only known fields',async()=>{
  const commit='a1b2c3d4'.repeat(5);
  const f=vi.fn(async()=>Response.json({ok:true,mode:'isolated-browser-worker',protocol:2,commit,extra:'x'}));
  const out=await createRemoteBrowserClient(env,f).health();
  expect(out).toMatchObject({configured:true,reachable:true,ok:true,protocol:2,commit});
  expect(out).not.toHaveProperty('extra');
  const args=f.mock.calls[0] as unknown as [string,RequestInit];
  expect(args[0]).toBe(env.HAFIZE_BROWSER_WORKER_ORIGIN+'/health');
  expect(args[1].redirect).toBe('error');
  expect(JSON.stringify(args)).not.toContain(env.HAFIZE_BROWSER_WORKER_TOKEN);
 });
 it('treats an odd answer or a network failure as unreachable and drops a malformed commit',async()=>{
  expect((await createRemoteBrowserClient(env,vi.fn(async()=>{throw Error('down');})).health()).reachable).toBe(false);
  expect((await createRemoteBrowserClient(env,vi.fn(async()=>Response.json({mode:'other'}))).health()).reachable).toBe(false);
  expect((await createRemoteBrowserClient(env,vi.fn(async()=>new Response('x'.repeat(5000)))).health()).reachable).toBe(false);
  expect((await createRemoteBrowserClient(env,vi.fn(async()=>Response.json({ok:true,mode:'isolated-browser-worker',protocol:2,commit:'<b>'}))).health()).commit).toBeNull();
 });
});
