// End-to-end: a Render restart wipes the local SQLite disk. The real server entry point boots, saves
// a memory, uploads its encrypted copy to a simulated private GitHub backup repository, stops, and a
// second boot on an empty data directory (same master key, like Render's environment) must bring
// the memory back before the user sees an empty Hafize. No real GitHub, key or quota is used.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {pathToFileURL} from 'node:url';
import {randomBytes} from 'node:crypto';

const dir=await mkdtemp(join(tmpdir(),'hafize-restart-restore-'));
const stateFile=join(dir,'fake-github.json'),preload=join(dir,'fake-github.mjs');
const REPO='backup-owner/hafize-yedek-test',TOKEN='github_pat_restart_test_'+randomBytes(8).toString('hex');
await writeFile(preload,`
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
const file=${JSON.stringify(stateFile)};
const load=()=>existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{blobs:{},trees:{},commits:{},refs:{}};
const sha=x=>createHash('sha1').update(x).digest('hex');
const realFetch=globalThis.fetch;
globalThis.fetch=async(input,init={})=>{
  const url=String(input instanceof Request?input.url:input);
  if(!url.startsWith('https://api.github.com/repos/${REPO}'))throw new TypeError('network blocked in test');
  if(init.headers?.Authorization!=='Bearer ${TOKEN}')return Response.json({},{status:401});
  // Publish complete snapshots atomically: the parent polls this file while the\n  // child writes it. Never expose a truncated JSON document to the reader.\n  const db=load(),save=()=>{const temporary=file+'.'+process.pid+'.tmp';writeFileSync(temporary,JSON.stringify(db));renameSync(temporary,file);};
  const path=new URL(url).pathname.replace('/repos/${REPO}',''),method=init.method??'GET',body=init.body?JSON.parse(String(init.body)):null;
  if(method==='GET'&&path==='')return Response.json({private:true,visibility:'private',full_name:'${REPO}',permissions:{admin:true,push:true,pull:true}});
  if(method==='POST'&&path==='/git/blobs'){const s=sha(body.content);db.blobs[s]=body.content;save();return Response.json({sha:s},{status:201});}
  if(method==='POST'&&path==='/git/trees'){const s=sha(JSON.stringify(body.tree));db.trees[s]=body.tree;save();return Response.json({sha:s},{status:201});}
  if(method==='POST'&&path==='/git/commits'){const s=sha(JSON.stringify(body)+Math.random());db.commits[s]={tree:body.tree,parents:body.parents};save();return Response.json({sha:s},{status:201});}
  const ref=/^\\/git\\/refs\\/heads\\/(.+)$/.exec(path)?.[1];
  if(ref&&method==='PATCH'){if(!db.refs[ref])return Response.json({},{status:422});db.refs[ref]=body.sha;save();return Response.json({});}
  if(ref&&method==='DELETE'){delete db.refs[ref];save();return new Response(null,{status:204});}
  if(method==='POST'&&path==='/git/refs'){db.refs[body.ref.replace('refs/heads/','')]=body.sha;save();return Response.json({},{status:201});}
  const treeOf=/^\\/git\\/trees\\/(.+)$/.exec(path)?.[1];
  if(treeOf&&method==='GET'){const head=db.refs[decodeURIComponent(treeOf)];if(!head)return Response.json({},{status:404});return Response.json({tree:db.trees[db.commits[head].tree]});}
  const blob=/^\\/git\\/blobs\\/(\\w+)$/.exec(path)?.[1];
  if(blob&&method==='GET')return Response.json({content:db.blobs[blob],encoding:'base64'});
  return Response.json({},{status:404});
};`);
const masterKey=randomBytes(32).toString('hex');
async function boot(dataDir){
  const reservation=createServer();await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve)});
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const env={PATH:process.env.PATH||'',HOME:dir,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),HAFIZE_AUTH_REQUIRED:'false',HAFIZE_DATA_DIR:dataDir,HAFIZE_WORKSPACE_DIR:join(dataDir,'workspace'),HAFIZE_DAILY_IMPROVEMENT:'false',HAFIZE_MASTER_KEY:masterKey,HAFIZE_BACKUP_GITHUB_REPO:REPO,HAFIZE_BACKUP_GITHUB_TOKEN:TOKEN,HAFIZE_BACKUP_UPSTASH:'off'};
  const child=spawn(process.execPath,['--import',pathToFileURL(preload).href,'--import','./lib/production-guard.ts','server.ts'],{env,stdio:['ignore','pipe','pipe']});
  const server={child,base:'http://127.0.0.1:'+port,output:''};
  child.stdout.on('data',d=>{server.output=(server.output+d).slice(-20000)});child.stderr.on('data',d=>{server.output=(server.output+d).slice(-20000)});
  server.closed=new Promise(resolve=>child.once('close',resolve));
  const deadline=Date.now()+30_000;
  for(;;){try{if((await fetch(server.base+'/api/health/live',{signal:AbortSignal.timeout(1000)})).ok)return server;}catch{} if(Date.now()>deadline)throw Error('startup failed\n'+server.output); await new Promise(r=>setTimeout(r,250));}
}
async function stop(server){if(!server||server.child.exitCode!==null)return;server.child.kill('SIGTERM');await Promise.race([server.closed,new Promise(r=>setTimeout(()=>{server.child.kill('SIGKILL');r()},5000))]);}
async function until(what,check,ms=45_000){const end=Date.now()+ms;for(;;){const value=await check();if(value)return value;if(Date.now()>end)throw Error('timed out waiting for '+what);await new Promise(r=>setTimeout(r,500));}}
const note='Test notu: Eskişehir ziyareti '+randomBytes(4).toString('hex');
const listed=async server=>{const r=await fetch(server.base+'/api/memory');if(!r.ok)return null;const {records}=await r.json();return records.find(x=>String(x.content).includes(note))||null;};
let first,second;
try{
  first=await boot(join(dir,'disk-1'));
  const saved=await fetch(first.base+'/api/memory',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({content:note})});
  assert.ok([200,201].includes(saved.status),'memory save '+saved.status+' '+await saved.text());
  assert.ok(await listed(first),'memory listed on first boot');
  // The automatic sync uploads the encrypted copy a few seconds after start-up.
  const uploaded=await until('encrypted upload',async()=>{if(!existsSync(stateFile))return null;const db=JSON.parse(await readFile(stateFile,'utf8'));return Object.keys(db.refs).length&&Object.keys(db.blobs).length?db:null;});
  const stored=Object.values(uploaded.blobs).map(b=>Buffer.from(b,'base64').toString('latin1')).join('');
  assert.ok(!stored.includes(note),'the backup repository holds only ciphertext');
  await stop(first);
  // Render restart: a fresh, empty disk.
  second=await boot(join(dir,'disk-2'));
  const restored=await until('memory restored on empty disk',()=>listed(second));
  assert.equal(restored.content,note);
  assert.match(second.output,/hafize\.backup\.restored/,'restore is logged');
  console.log('Render restart on an empty disk: encrypted GitHub copy restored the memory: PASS');
}catch(error){console.error(first?.output?.slice(-3000)||'',second?.output?.slice(-3000)||'');throw error;}
finally{await stop(first);await stop(second);await rm(dir,{recursive:true,force:true});}
