import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
test('audit inventories source, reports syntax defects and never executes it',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hafize-night-audit-'));
 try{
  const git=(...args)=>execFileSync('git',args,{cwd:dir,stdio:'ignore'});
  git('init');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
  writeFileSync(join(dir,'a.js'),'throw new Error("do not execute");');
  writeFileSync(join(dir,'b.json'),'{"valid":true}');
  writeFileSync(join(dir,'c.ts'),'export const n:number=1;');
  writeFileSync(join(dir,'d.py'),'raise RuntimeError("do not execute")');
  writeFileSync(join(dir,'bad.mjs'),'export const = 2');
  writeFileSync(join(dir,'bad.json'),'{');
  git('add','.');git('commit','-m','fixture');
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('./nightly-source-audit.mjs',import.meta.url))],{cwd:dir,encoding:'utf8',timeout:20000});
  assert.equal(result.status,1,result.stderr);
  const r=JSON.parse(readFileSync(join(dir,'hafize-nightly-source-audit.json'),'utf8'));
  assert.equal(r.tracked,6);assert.equal(r.groups.javascript.checked,2);assert.equal(r.groups.javascript.failed,1);
  assert.equal(r.groups.python.checked,1);assert.equal(r.groups.python.failed,0);assert.equal(r.groups.json.failed,1);assert.equal(r.groups.typescript.inventory,1);
  assert.deepEqual(r.findings.map(f=>f.path).sort(),['bad.json','bad.mjs']);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('reports Unicode source, skipped file reasons and missing tracked files without losing the report',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hafize-night-audit-coverage-'));
 try{
  const git=(...args)=>execFileSync('git',args,{cwd:dir,stdio:'ignore'});
  git('init');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
  writeFileSync(join(dir,'Türkçe kaynak.js'),'export const = 1');
  writeFileSync(join(dir,'missing.js'),'export const n=1;');
  writeFileSync(join(dir,'oversized.json'),' '.repeat(2*1024*1024+1));
  writeFileSync(join(dir,'.env'),'fixture only');
  writeFileSync(join(dir,'bad[filename].js'),'export const n=1;');
  git('add','.');git('commit','-m','fixture');
  rmSync(join(dir,'missing.js'));
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('./nightly-source-audit.mjs',import.meta.url))],{cwd:dir,encoding:'utf8',timeout:20000});
  assert.equal(result.status,1,result.stderr);
  const r=JSON.parse(readFileSync(join(dir,'hafize-nightly-source-audit.json'),'utf8'));
  assert.equal(r.tracked,5);assert.equal(r.skipped,3);
  assert.deepEqual(r.skipReasons,{nonRegularIndex:0,unsafePath:1,excluded:1,oversized:1,nonRegularFile:0});
  assert.equal(r.groups.javascript.checked,1);
  assert.equal(r.findings[0].path,'Türkçe kaynak.js');
  assert.deepEqual(r.inventoryErrors,[{path:'missing.js',reason:'missing_or_unreadable'}]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
