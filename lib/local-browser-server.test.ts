import {describe,it,expect,vi} from 'vitest';
import {createLocalBrowserServer,LOCAL_BROWSER_ORIGINS} from '../browser-worker/local-server.mjs';

const pairing='a'.repeat(64),scope='b'.repeat(64),origin=LOCAL_BROWSER_ORIGINS[0]!;
const target='https://kentrehberi.ankara.bel.tr/';
describe('loopback companion security and API',()=>{
 it('authenticates exact origin, scope, and pairing; requires explicit POST, never exposes code or cookies',async()=>{
  const execute=vi.fn(async()=>({closed:true}));
  const server=createLocalBrowserServer({manager:{execute},pairingCode:pairing,port:0});
  const base=await server.start();
  const headers={Origin:origin,Authorization:'Bearer '+pairing,'Content-Type':'application/json','X-Browser-Scope':scope};
  const request=(body:unknown,extra:Record<string,string>={})=>fetch(base+'/v1/local',{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)});
  try{
   expect(base).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
   const probe=await request({op:'probe'});
   expect(probe.status).toBe(200);
   expect(probe.headers.get('access-control-allow-origin')).toBe(origin);
   expect(probe.headers.get('access-control-allow-credentials')).toBeNull();
   expect(probe.headers.get('cache-control')).toBe('no-store');
   expect(await probe.json()).toEqual({ok:true,protocol:1,mode:'local-companion'});
   expect((await request({op:'open',url:target},{Origin:'https://evil.example'})).status).toBe(403);
   expect((await request({op:'open',url:target},{Origin:'null'})).status).toBe(403);
   expect((await request({op:'open',url:target},{Authorization:'Bearer wrong'})).status).toBe(401);
   expect((await request({op:'open',url:target},{'X-Browser-Scope':'bad'})).status).toBe(400);
   expect((await fetch(base+'/v1/local',{headers})).status).toBe(405);
   expect((await request({op:'open',url:'x'.repeat(5000)})).status).toBe(413);
   expect(execute).not.toHaveBeenCalled();
   const response=await request({op:'close',id:'12345678-1234-1234-1234-123456789012'});
   expect(response.status).toBe(200);
   expect(execute).toHaveBeenCalledWith(scope,{op:'close',id:'12345678-1234-1234-1234-123456789012'},expect.stringMatching(/^[a-f0-9]{64}$/));
   expect(JSON.stringify(execute.mock.calls)).not.toContain(pairing);
  }finally{await server.close();}
 });
 it('only permits the exact private network preflight for trusted Hafize origins',async()=>{
  const server=createLocalBrowserServer({manager:{execute:vi.fn()},pairingCode:pairing,port:0});
  const base=await server.start();
  const preflight=(extra:Record<string,string>)=>fetch(base+'/v1/local',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, content-type, x-browser-scope','Access-Control-Request-Private-Network':'true',...extra}});
  try{
   const ok=await preflight({});expect(ok.status).toBe(204);expect(ok.headers.get('access-control-allow-private-network')).toBe('true');
   expect((await preflight({Origin:'https://evil.example'})).status).toBe(403);
   expect((await preflight({'Access-Control-Request-Method':'GET'})).status).toBe(403);
   expect((await preflight({'Access-Control-Request-Headers':'x-evil'})).status).toBe(403);
  }finally{await server.close();}
 });
});
