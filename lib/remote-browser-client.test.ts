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
