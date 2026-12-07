import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
const dir=mkdtempSync(join(tmpdir(),'hafize-roles-'));
const server=`
let user;
globalThis.fetch=async(url,init)=>{
  if(url==='https://oauth2.googleapis.com/token'){
    user=init.body.get('code');return Response.json({access_token:'mock',token_type:'Bearer'});
  }
  if(url==='https://openidconnect.googleapis.com/v1/userinfo')return Response.json({email:user+'@gmail.com',sub:user==='owner'?'100':'101',email_verified:true});
  throw Error('Unexpected network request');
};
await import('./lib/production-guard.ts');
const {createServer}=await import('node:http');
const s=createServer((req,res)=>res.end('ok'));
s.listen(0,'127.0.0.1',()=>process.send(s.address().port));`;
const child=spawn(process.execPath,['--input-type=module','-e',server],{stdio:['ignore','ignore','inherit','ipc'],env:{
  PATH:process.env.PATH,HOST:'127.0.0.1',NODE_ENV:'production',HAFIZE_DATA_DIR:dir,HAFIZE_AUTH_REQUIRED:'true',HAFIZE_AUTH_TOKEN:'x'.repeat(64),
  HAFIZE_GMAIL_MEMBERS:'true',HAFIZE_GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',HAFIZE_GOOGLE_CLIENT_SECRET:'mock-client-secret',
  HAFIZE_GOOGLE_ORIGIN:'https://hafize.example.com',HAFIZE_GOOGLE_OWNER_EMAIL:'owner@gmail.com'}});
try{
  const [port]=await once(child,'message'),base='http://127.0.0.1:'+port;
  const req=(path,cookie='',method='GET',csrf='')=>fetch(base+path,{method,headers:{cookie,'x-hafize-csrf':csrf},redirect:'manual'});
  async function login(role){
    const start=await req('/api/auth/google/start'),state=new URL(start.headers.get('location')).searchParams.get('state');
    const res=await req('/api/auth/google/callback?state='+state+'&code='+role,start.headers.getSetCookie()[0].split(';')[0]);
    assert.equal(res.status,303);assert.equal(res.headers.get('location'),role==='owner'?'/':'/member.html');return res.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
  }
  assert.equal((await req('/api/admin/directory')).status,401);
  assert.equal((await req('/api/admin/directory?view=summary')).status,401);
  assert.equal((await req('/api/admin/directory?view=analytics')).status,401);
  const member=await login('member'),owner=await login('owner');
  const ownerMemberPage=await req('/member.html',owner);
  assert.equal(ownerMemberPage.status,303);
  assert.equal(ownerMemberPage.headers.get('location'),'/');
  assert.equal((await req('/',owner)).status,200);
  const ownerAccountCookie=owner.split('; ').find(s=>s.startsWith('__Host-hafize_account='));
  assert.equal((await req('/',ownerAccountCookie)).status,200);
  const firstNavigation=await(await req('/api/auth/session',ownerAccountCookie)).json();
  assert.equal(firstNavigation.admin,false);assert.equal(firstNavigation.googleAccountVerificationRequired,true);
  assert.equal((await req('/api/admin/system',ownerAccountCookie)).status,403);
  assert.equal((await(await req('/api/auth/session',owner)).json()).admin,true);
  assert.equal((await req('/',member)).headers.get('location'),'/member.html');
  assert.equal((await req('/member.html',member)).status,200);
  assert.equal((await req('/member.html')).status,200);
  assert.equal((await req('/api/admin/directory',member)).status,403);
  assert.equal((await req('/api/admin/directory?view=summary',member)).status,403);
  assert.equal((await req('/api/admin/directory?view=analytics',member)).status,403);
  assert.equal((await req('/api/agent/run',member,'POST')).status,403);
  assert.equal((await req('/api/backup',member)).status,403);
  assert.equal((await req('/api/chat',member,'POST')).status,403);
  const {csrf}=await(await req('/api/auth/session',member)).json();
  assert.equal((await req('/api/chat',member,'POST',csrf)).status,200);
  const records=await(await req('/api/admin/directory',owner)).json();
  assert.equal(records.total,2);
  const summary=await(await req('/api/admin/directory?view=summary',owner)).json();
  assert.equal(summary.users,2);assert.equal(summary.active24h,2);
  assert.equal(summary.active7d,2);assert.ok(summary.events24h>=2);
  assert.ok(!JSON.stringify(summary).includes('@gmail.com'));
  const analytics=await(await req('/api/admin/directory?view=analytics',owner)).json();
  assert.equal(analytics.trend.length,14);assert.ok(analytics.sampleSize>=2);
  assert.ok(!JSON.stringify(analytics).includes('@gmail.com'));
  assert.equal((await req('/api/auth/logout',member,'POST',csrf)).status,200);
  assert.equal((await req('/api/chat',member,'POST',csrf)).status,401);
  const fresh=await login('member');
  const memberCsrf=(await(await req('/api/auth/session',fresh)).json()).csrf;
  const ownerCsrf=(await(await req('/api/auth/session',owner)).json()).csrf;
  const control=(cookie,csrf,sub,action)=>fetch(base+'/api/admin/account-control',{method:'POST',headers:{cookie,'x-hafize-csrf':csrf,'content-type':'application/json'},body:JSON.stringify({sub,action})});
  assert.equal((await control(fresh,memberCsrf,'100','suspend')).status,403);
  assert.equal((await control(owner,'','101','suspend')).status,403);
  assert.equal((await control(owner,ownerCsrf,'100','suspend')).status,403);
  const tag=(cookie,csrf,sub,labels)=>fetch(base+'/api/admin/account-labels',{method:'POST',headers:{cookie,'x-hafize-csrf':csrf,'content-type':'application/json'},body:JSON.stringify({sub,labels})});
  assert.equal((await tag(fresh,memberCsrf,'101',['VIP'])).status,403);
  assert.equal((await tag(owner,'','101',['VIP'])).status,403);
  assert.equal((await tag(owner,ownerCsrf,'101',['<script>'])).status,400);
  assert.equal((await tag(owner,ownerCsrf,'101',['VIP','Beta'])).status,200);
  const tagged=await(await req('/api/admin/directory?q=VIP',owner)).json();
  assert.equal(tagged.rows[0].sub,'101');assert.deepEqual(tagged.rows[0].labels,['VIP','Beta']);
  assert.equal((await tag(owner,ownerCsrf,'101',[])).status,200);
  const location=(city)=>fetch(base+'/api/account/city',{method:'POST',headers:{cookie:fresh,'x-hafize-csrf':memberCsrf,'content-type':'application/json'},body:JSON.stringify({city})});
  assert.equal((await location('Yaklaşık koordinat: 39.9876, 32.1234')).status,200);
  const locations=await(await req('/api/admin/directory?q=member@gmail.com',owner)).json();
  assert.equal(locations.rows[0].city,'Yaklaşık koordinat: 40.0, 32.1');
  assert.equal((await location('')).status,200);
  const adminPost=(endpoint,cookie,csrf,payload)=>fetch(base+endpoint,{method:'POST',headers:{cookie,'x-hafize-csrf':csrf,'content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await req('/api/admin/system',fresh)).status,403);
  assert.equal((await req('/api/admin/system',owner)).status,200);
  assert.equal((await adminPost('/api/admin/account-quota',fresh,memberCsrf,{sub:'101',limit:0})).status,403);
  assert.equal((await adminPost('/api/admin/account-quota',owner,ownerCsrf,{sub:'101',limit:0})).status,200);
  assert.equal((await req('/api/chat',fresh,'POST',memberCsrf)).status,429);
  assert.equal((await adminPost('/api/admin/account-quota',owner,ownerCsrf,{sub:'101',limit:100})).status,200);
  assert.equal((await adminPost('/api/admin/account-delete',fresh,memberCsrf,{sub:'101',email:'member@gmail.com'})).status,403);
  assert.equal((await adminPost('/api/admin/account-delete',owner,ownerCsrf,{sub:'100',email:'owner@gmail.com'})).status,403);
  assert.equal((await control(owner,ownerCsrf,'101','suspend')).status,200);
  assert.equal((await req('/api/chat',fresh,'POST',memberCsrf)).status,401);
  assert.equal((await control(owner,ownerCsrf,'101','restore')).status,200);
  const restored=await login('member');
  const restoredCsrf=(await(await req('/api/auth/session',restored)).json()).csrf;
  assert.ok(restoredCsrf);
  assert.equal((await control(owner,ownerCsrf,'101','revoke')).status,200);
  assert.equal((await req('/api/chat',restored,'POST',restoredCsrf)).status,401);
  const log=await(await req('/api/admin/directory?view=events&event=admin.suspend',owner)).json();
  assert.equal(log.total,1);
  assert.equal((await adminPost('/api/admin/account-delete',owner,ownerCsrf,{sub:'101',email:'wrong@gmail.com'})).status,409);
  assert.equal((await adminPost('/api/admin/account-delete',owner,ownerCsrf,{sub:'101',email:'member@gmail.com'})).status,200);
  const deleted=await(await req('/api/admin/directory?q=member@gmail.com',owner)).json();assert.equal(deleted.total,0);
  console.log('Google owner, member and anonymous authorization verified');
}finally{child.kill();await once(child,'exit');rmSync(dir,{recursive:true,force:true});}
