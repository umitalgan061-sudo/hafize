import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
const dir=mkdtempSync(join(tmpdir(),'hafize-owner-recovery-'));
const server=`
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
let user;
const file=process.env.TEST_DURABLE;
globalThis.fetch=async(url,init)=>{
 if(url==='https://oauth2.googleapis.com/token'){user=init.body.get('code');return Response.json({access_token:'mock',token_type:'Bearer'});}
 if(url==='https://openidconnect.googleapis.com/v1/userinfo')return Response.json({email:user+'@gmail.com',sub:user==='owner'?'100':'101',email_verified:true});
 if(url==='https://test.upstash.io'){
   const args=JSON.parse(init.body),state=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{};
   let result=1;
   if(args[0]==='SET'){state[args[1]]=args[2];writeFileSync(file,JSON.stringify(state));result='OK';}
   else if(args[0]==='DEL'){delete state[args[1]];writeFileSync(file,JSON.stringify(state));}
   else if(args[0]==='EVAL'&&args[1].includes("redis.call('GET',KEYS[1])"))result=state[args[3]]||'';
   else if(args[0]==='EVAL'&&args[1].includes('return {1,p.suspended'))result=[1,0,0];
   return Response.json({result});
 }
 throw Error('Unexpected network');
};
await import('./lib/production-guard.ts');
const {createServer}=await import('node:http');
const s=createServer((req,res)=>res.end('ok'));s.listen(0,'127.0.0.1',()=>process.send(s.address().port));`;
let child,base;
async function start(name){
 child=spawn(process.execPath,['--input-type=module','-e',server],{stdio:['ignore','ignore','inherit','ipc'],env:{PATH:process.env.PATH,HOST:'127.0.0.1',NODE_ENV:'production',HAFIZE_DATA_DIR:join(dir,name),TEST_DURABLE:join(dir,'redis.json'),HAFIZE_AUTH_REQUIRED:'true',HAFIZE_AUTH_TOKEN:'x'.repeat(64),HAFIZE_GMAIL_MEMBERS:'true',HAFIZE_GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',HAFIZE_GOOGLE_CLIENT_SECRET:'mock-client-secret',HAFIZE_GOOGLE_ORIGIN:'https://hafize.example.com',HAFIZE_GOOGLE_OWNER_EMAIL:'owner@gmail.com',UPSTASH_REDIS_REST_URL:'https://test.upstash.io',UPSTASH_REDIS_REST_TOKEN:'mock'}});
 const [port]=await once(child,'message');base='http://127.0.0.1:'+port;
}
async function stop(){if(child&&child.exitCode===null){child.kill();await once(child,'exit');}child=null;}
const req=(path,cookie='',method='GET',csrf='')=>fetch(base+path,{method,headers:{cookie,'x-hafize-csrf':csrf},redirect:'manual'});
const session=async(cookie)=> (await req('/api/auth/session',cookie)).json();
async function login(role){
 const start=await req('/api/auth/google/start'),state=new URL(start.headers.get('location')).searchParams.get('state');
 const res=await req('/api/auth/google/callback?state='+state+'&code='+role,start.headers.getSetCookie()[0].split(';')[0]);assert.equal(res.status,303);
 return res.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
}
try{
 await start('first');
 const owner=await login('owner'),member=await login('member');
 assert.equal((await session(owner)).admin,true);
 assert.notEqual((await session(member)).admin,true);
 const csrf=(await session(owner)).csrf;
 await stop();await start('second');
 assert.equal((await session(owner)).admin,true);
 assert.equal((await session(owner)).csrf,csrf);
 assert.equal((await req('/api/admin/system',owner)).status,200);
 assert.notEqual((await session(member)).admin,true);
 const ownerOnly=owner.split('; ').filter(s=>s.startsWith('hafize_session=')).join('; ');
 assert.notEqual((await session(ownerOnly)).admin,true);
 const swapped=ownerOnly+'; '+member.split('; ').find(s=>s.startsWith('__Host-hafize_account='));
 assert.notEqual((await session(swapped)).admin,true);
 assert.equal((await req('/api/auth/logout',owner,'POST',csrf)).status,200);
 await stop();await start('third');
 assert.notEqual((await session(owner)).admin,true);
 assert.equal((await req('/api/admin/system',owner)).status,401);
 console.log('OK: verified owner survives instance replacement; mixed credentials and logged-out sessions denied');
}finally{await stop();rmSync(dir,{recursive:true,force:true});}
