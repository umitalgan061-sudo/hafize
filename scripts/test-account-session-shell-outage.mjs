import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir=mkdtempSync(join(tmpdir(),'hafize-session-outage-'));
const unavailable=join(dir,'not-a-directory');
writeFileSync(unavailable,'simulate inaccessible account directory');
const script=`
await import('./lib/production-guard.ts');
const {createServer}=await import('node:http');
const s=createServer((req,res)=>{res.end('public listener: '+req.url);});
s.listen(0,'127.0.0.1',()=>process.send(s.address().port));`;
const child=spawn(process.execPath,['--input-type=module','-e',script],{
  stdio:['ignore','ignore','inherit','ipc'],
  env:{PATH:process.env.PATH,HOST:'127.0.0.1',NODE_ENV:'production',HAFIZE_DATA_DIR:unavailable,HAFIZE_AUTH_REQUIRED:'true',HAFIZE_AUTH_TOKEN:'x'.repeat(64),HAFIZE_GMAIL_MEMBERS:'true',HAFIZE_GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',HAFIZE_GOOGLE_CLIENT_SECRET:'mock-client-secret',HAFIZE_GOOGLE_ORIGIN:'https://hafize.example.com',HAFIZE_GOOGLE_OWNER_EMAIL:'owner@gmail.com'}
});
try {
  const [port]=await once(child,'message');
  const request=(path,method='GET')=>fetch('http://127.0.0.1:'+port+path,{method,headers:{cookie:'__Host-hafize_account='+'a'.repeat(64)},redirect:'manual'});
  for(const path of ['/','/index.html','/styles.css','/typed-build/sw.js','/typed-build/chunk-ABC.js','/manifest.webmanifest','/release.json']){
    const res=await request(path);
    assert.equal(res.status,200,path);
    assert.equal(await res.text(),'public listener: '+path);
  }
  assert.equal((await request('/','HEAD')).status,200);
  for(const [path,method] of [['/api/auth/session','GET'],['/api/chat','POST'],['/api/admin/directory','GET'],['/api/conversations','GET'],['/admin.html','GET'],['/member.html','GET'],['/','POST'],['/typed-build/secret.json','GET']]){
    const res=await request(path,method);
    assert.equal(res.status,503,path);
    assert.equal(res.headers.get('retry-after'),'15');
    if(path.endsWith('.html')&&method==='GET'){
      // Private pages explain the outage instead of redirecting silently; they still fail closed.
      assert.match(res.headers.get('content-type')||'',/^text\/html/);
      assert.equal(res.headers.get('x-hafize-error'),'ACCOUNT_SESSION_UNAVAILABLE');
      const page=await res.text();
      assert.match(page,/Tekrar dene/);
      assert.doesNotMatch(page,/<script/i);
      continue;
    }
    const data=await res.json();
    assert.equal(data.error,'ACCOUNT_SESSION_UNAVAILABLE');
    if(path==='/api/auth/session'){
      assert.equal(data.required,true);assert.equal(data.authenticated,false);assert.equal(data.csrf,'');assert.equal(data.googleEnabled,true);
    }
  }
  const anonymous=await fetch('http://127.0.0.1:'+port+'/api/admin/directory');
  assert.equal(anonymous.status,401);
  console.log('Account outage: public shell available; private routes fail closed');
} finally {child.kill();await once(child,'exit');rmSync(dir,{recursive:true,force:true});}
