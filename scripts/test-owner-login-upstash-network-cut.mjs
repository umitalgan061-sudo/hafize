import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir=mkdtempSync(join(tmpdir(),'hafize-owner-netcut-'));
const script=`
let identity;
globalThis.fetch=async(url,init)=>{
  if(url==='https://oauth2.googleapis.com/token'){
    identity=init.body.get('code');return Response.json({access_token:'mock',token_type:'Bearer'});
  }
  if(url==='https://openidconnect.googleapis.com/v1/userinfo')return Response.json({email:identity+'@gmail.com',sub:identity==='owner'?'100':'101',email_verified:true});
  if(String(url).startsWith('https://test.upstash.io'))throw new TypeError('fetch failed: getaddrinfo ENOTFOUND test.upstash.io');
  throw Error('unexpected upstream');
};
await import('./lib/production-guard.ts');
const {createServer}=await import('node:http');
const s=createServer((req,res)=>res.end('ok'));
s.listen(0,'127.0.0.1',()=>process.send(s.address().port));`;
const child=spawn(process.execPath,['--input-type=module','-e',script],{
  stdio:['ignore','ignore','inherit','ipc'],
  env:{PATH:process.env.PATH,HOST:'127.0.0.1',NODE_ENV:'production',HAFIZE_DATA_DIR:dir,HAFIZE_AUTH_REQUIRED:'true',HAFIZE_AUTH_TOKEN:'x'.repeat(64),HAFIZE_GMAIL_MEMBERS:'true',HAFIZE_GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',HAFIZE_GOOGLE_CLIENT_SECRET:'mock-client-secret',HAFIZE_GOOGLE_ORIGIN:'https://hafize.example.com',HAFIZE_GOOGLE_OWNER_EMAIL:'owner@gmail.com',UPSTASH_REDIS_REST_URL:'https://test.upstash.io',UPSTASH_REDIS_REST_TOKEN:'test'}
});
try{
  const [port]=await once(child,'message'),base='http://127.0.0.1:'+port;
  const req=(path,cookie='',method='GET',csrf='')=>fetch(base+path,{method,headers:{cookie,'x-hafize-csrf':csrf},redirect:'manual'});
  async function login(role){
    const start=await req('/api/auth/google/start');
    const state=new URL(start.headers.get('location')).searchParams.get('state');
    return req('/api/auth/google/callback?state='+state+'&code='+role,start.headers.getSetCookie()[0].split(';')[0]);
  }
  const denied=await login('member');
  assert.equal(denied.status,303);assert.equal(denied.headers.get('location'),'/?login_error=google');
  const owner=await login('owner');
  assert.equal(owner.status,303);assert.equal(owner.headers.get('location'),'/');
  const cookie=owner.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
  const session=await(await req('/api/auth/session',cookie)).json();
  assert.equal(session.authenticated,true);assert.equal(session.admin,true);assert.ok(session.csrf);
  assert.equal((await req('/api/chat',cookie,'POST')).status,403);
  assert.equal((await req('/api/chat',cookie,'POST',session.csrf)).status,200);
  assert.equal((await req('/api/admin/system',cookie)).status,200);
  assert.equal((await req('/api/admin/system')).status,401);
  const unknown=cookie.replace(/__Host-hafize_account=[a-f0-9]{64}/,'__Host-hafize_account='+'f'.repeat(64));
  assert.equal((await req('/',unknown)).status,200);
  assert.equal((await req('/api/auth/session',unknown)).status,503);
  assert.equal((await req('/api/admin/system',unknown)).status,503);
  assert.equal((await req('/api/auth/logout',cookie,'POST')).status,403);
  assert.equal((await req('/api/auth/logout',cookie,'POST',session.csrf)).status,200);
  assert.equal((await req('/api/admin/system',cookie)).status,503);
  console.log('Upstash network cut: fresh verified owner keeps a local session; other accounts and unknown sessions fail closed');
}finally{child.kill();await once(child,'exit');rmSync(dir,{recursive:true,force:true});}
