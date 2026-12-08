import {describe,it,expect} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {createAgentTurnCheckpoints} from './agent-turn-checkpoints.ts';
import {developmentTaskDigest,resumeFileCandidates,verifiedResumeReceipt,canResumeExpiredScopedTask} from './agent-delivery-resume.ts';
import {githubReceipt,missingRequestedFiles} from './github-run-evidence.ts';
const request='GitHub deposu: owner/repo\nMevcut hafize/auto-game dalında projeyi geliştir, dosyaları düzenle ve commit et.\nAşağıdaki dosyaları düzenle:\n1. game/a.js\n2. game/b.js\nYeni dal veya PR oluşturma. Merge ve canlı yayın yapma.';
const blobSha='a'.repeat(40),commitSha='b'.repeat(40);
const scope={repository:'owner/repo',branch:'hafize/auto-game',path:'game/a.js'};
const receipts=githubReceipt('github_develop',{ok:true,value:{action:'file',verified:true,...scope,blobSha,commitSha}});
const prior={status:'interrupted',taskDigest:developmentTaskDigest(request),pending:[],receipts};
describe('resume exact scoped development',()=>{
 it('revalidates same-task historical commits, never counts different blobs or replayed authorization',()=>{
  expect(prior.taskDigest).toMatch(/^[a-f0-9]{64}$/);
  const rows=resumeFileCandidates(request,prior,true);
  expect(rows).toEqual([{path:scope.path,blobSha,commitSha}]);
  expect(resumeFileCandidates(request,prior,false)).toEqual([]);
  expect(resumeFileCandidates(request+'\nYeni kapsam.',prior,true)).toEqual([]);
  expect(resumeFileCandidates(request,{...prior,pending:[{}]},true)).toEqual([]);
  expect(resumeFileCandidates(request,{...prior,status:'cancelled'},true)).toEqual([]);
  expect(verifiedResumeReceipt(request,rows[0]!,{sha:'c'.repeat(40)})).toBeNull();
  const restored=verifiedResumeReceipt(request,rows[0]!,{sha:blobSha})!;
  expect(restored.resumed).toBe(true);
  expect(restored.line).toContain('yeni commit değil');
  const read=githubReceipt('github_read_file',{ok:true,value:{repository:scope.repository,ref:scope.branch,path:scope.path,sha:blobSha}});
  expect(missingRequestedFiles(request,[...read,restored])).toEqual(['game/b.js']);
 });
 it('persists historical candidates separately from verified current-run receipts',()=>{
  const db=new DatabaseSync(':memory:'),turns=createAgentTurnCheckpoints({db,cipherFor:()=>({encrypt:v=>v,decrypt:v=>v})});
  const candidates=resumeFileCandidates(request,prior,true);
  expect(turns.begin('owner','conversation','new-turn',[],{taskDigest:prior.taskDigest,resumeFiles:candidates}).accepted).toBe(true);
  expect(turns.get('owner','new-turn')).toMatchObject({taskDigest:prior.taskDigest,resumeFiles:candidates,receipts:[]});
  turns.finish('owner','new-turn','interrupted');
  expect(resumeFileCandidates(request,turns.get('owner','new-turn'),true)).toEqual(candidates);
  db.close();
 });
 it('does not accept historical receipts from another branch, repository or unlisted file',()=>{
  for(const row of [{...receipts[0]!,branch:'main'},{...receipts[0]!,repository:'other/repo'},{...receipts[0]!,path:'game/c.js'}])expect(resumeFileCandidates(request,{...prior,receipts:[row]},true)).toEqual([]);
 });
});

it('only allows a fresh continuation to reclaim the exact expired task without pending writes',()=>{
 const running={...prior,status:'running'};
 expect(canResumeExpiredScopedTask(request,running,true)).toBe(true);
 expect(canResumeExpiredScopedTask(request,running,false)).toBe(false);
 expect(canResumeExpiredScopedTask(request+'\nDifferent task',running,true)).toBe(false);
 expect(canResumeExpiredScopedTask(request,{...running,pending:[{}]},true)).toBe(false);
 expect(canResumeExpiredScopedTask(request,{...running,taskDigest:undefined},true)).toBe(false);
 expect(canResumeExpiredScopedTask(request,{...running,status:'cancelled'},true)).toBe(false);
});

it('reuses only terminal same-task Retake broad evidence, and rejects different heads or unverified blobs',async()=>{
 const {retakeBroadResumeCandidate,verifiedBroadResumeReceipt}=await import('./agent-delivery-resume.ts');
 const repository='umitalgan061-sudo/retake',branch='hafize/auto-retake',path='src/depth.js';
 const request="Retake'i kapsamlı geliştir, merge et ve canlıya al.\nGitHub deposu: "+repository;
 const rows=[...githubReceipt('github_read_file',{ok:true,value:{repository,path,ref:'main',sha:blobSha}}),...githubReceipt('github_develop',{ok:true,value:{action:'branch',repository,branch,fromSha:blobSha}}),...githubReceipt('github_develop',{ok:true,value:{action:'file',repository,branch,path,verified:true,blobSha,commitSha}})];
 const saved={status:'incomplete',taskDigest:developmentTaskDigest(request),pending:[],receipts:rows};
 const candidate=retakeBroadResumeCandidate(request,saved,true)!;
 expect(candidate).toMatchObject({repository,branch,head:commitSha,paths:['src/engine.js','src/depth.js','src/diagnostics.js']});
 expect(verifiedBroadResumeReceipt(candidate,candidate.files[0]!,{sha:blobSha})?.resumed).toBe(true);
 expect(verifiedBroadResumeReceipt(candidate,candidate.files[0]!,{sha:'c'.repeat(40)})).toBeNull();
 expect(retakeBroadResumeCandidate(request,saved,false)).toBeNull();
 expect(retakeBroadResumeCandidate(request+'\nFarklı görev.',saved,true)).toBeNull();
 expect(retakeBroadResumeCandidate(request,{...saved,pending:[{}]},true)).toBeNull();
 expect(retakeBroadResumeCandidate(request,{...saved,status:'running'},true)).toBeNull();
 expect(canResumeExpiredScopedTask(request,{...saved,status:'running'},true)).toBe(false);
 expect(retakeBroadResumeCandidate(request,{...saved,receipts:[...rows,{tool:'github_release',kind:'pull',line:'PR'}]},true)).toBeNull();
 expect(retakeBroadResumeCandidate(request,{...saved,receipts:rows.map(r=>r.kind==='file'?{...r,branch:'main'}:r)},true)).toBeNull();
});


describe('Hafize broad task recovery from exact server-held plan',()=>{
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-resume',paths=['public/typed/ui.ts','public/style.css'];
 const request="Hafize'yi kapsamlı geliştir, merge et ve canlıya al.\nGitHub deposu: "+repository;
 const broadPlan={repository,branch,paths};
 const rows=[...githubReceipt('github_read_file',{ok:true,value:{repository,path:paths[0],ref:'main',sha:blobSha}}),...githubReceipt('github_develop',{ok:true,value:{action:'branch',repository,branch,fromSha:blobSha}}),...githubReceipt('github_develop',{ok:true,value:{action:'file',repository,branch,path:paths[0],verified:true,blobSha,commitSha}})];
 const saved={status:'interrupted',taskDigest:developmentTaskDigest(request),pending:[],receipts:rows,broadPlan};
 it('restores the original bounded plan, not an inferred set of incidental read paths',async()=>{
  const {hafizeBroadResumeCandidate,verifiedBroadResumeReceipt}=await import('./agent-delivery-resume.ts');
  expect(saved.taskDigest).toMatch(/^[a-f0-9]{64}$/);
  const candidate=hafizeBroadResumeCandidate(request,saved,true)!;
  expect(candidate).toMatchObject({...broadPlan,head:commitSha});
  expect(verifiedBroadResumeReceipt(candidate,candidate.files[0]!,{sha:blobSha})?.resumed).toBe(true);
  expect(verifiedBroadResumeReceipt(candidate,candidate.files[0]!,{sha:commitSha})).toBeNull();
  expect(hafizeBroadResumeCandidate(request,{...saved,status:'running'},true)).toBeNull();
  expect(hafizeBroadResumeCandidate(request,{...saved,status:'running'},true,true)).toMatchObject({head:commitSha});
  expect(hafizeBroadResumeCandidate(request+' Farklı görev.',saved,true,true)).toBeNull();
 });
 it('rejects missing metadata, pending writes, past release decisions and changed scope',async()=>{
  const {hafizeBroadResumeCandidate,validHafizeBroadPlan}=await import('./agent-delivery-resume.ts');
  for(const invalid of [{...broadPlan,paths:['server.ts','public/style.css']},{...broadPlan,paths:[paths[0],paths[0]]},{...broadPlan,branch:'main'},{...broadPlan,paths:['public/../server.ts','public/style.css']}])expect(validHafizeBroadPlan(invalid)).toBe(false);
  for(const record of [{...saved,broadPlan:undefined},{...saved,pending:[{}]},{...saved,status:'answered'},{...saved,status:'cancelled'},{...saved,receipts:[...rows,{tool:'github_release',kind:'pull' as const,line:'PR'}]},{...saved,receipts:rows.map(r=>r.kind==='file'?{...r,branch:'main'}:r)}])expect(hafizeBroadResumeCandidate(request,record,true,true)).toBeNull();
  expect(hafizeBroadResumeCandidate(request,saved,false,true)).toBeNull();
 });
 it('retains bounded plan metadata in terminal checkpoints without including it in browser recovery',()=>{
  const db=new DatabaseSync(':memory:');
  try{
   const turns=createAgentTurnCheckpoints({db,cipherFor:()=>({encrypt:v=>v,decrypt:v=>v}),recoveryKey:Buffer.alloc(32,1)});
   expect(turns.begin('owner','chat','turn',[],{taskDigest:saved.taskDigest,resumeFiles:[]}).accepted).toBe(true);
   expect(turns.setBroadPlan('other','turn',broadPlan)).toBe(false);
   expect(turns.setBroadPlan('owner','turn',broadPlan)).toBe(true);
   expect(turns.setBroadPlan('owner','turn',{...broadPlan,paths:[...paths].reverse()})).toBe(false);
   turns.checkpoint('owner','turn',rows,[]);
   turns.finish('owner','turn','interrupted');
   expect(turns.get('owner','turn')?.broadPlan).toEqual(broadPlan);
   const capsule=turns.exportRecovery('owner','turn');
   expect(turns.importRecovery('owner','chat',capsule)).not.toHaveProperty('broadPlan');
  }finally{db.close();}
 });
});


it('recognizes bare continuation only for the exact prior authorized broad task',async()=>{
 const {exactBroadContinuation}=await import('./agent-delivery-resume.ts');
 const repository='umitalgan061-sudo/hafize',branch='hafize/auto-continue',paths=['public/typed/ui.ts','public/style.css'];
 const raw="Hafize'yi kapsamlı geliştir, merge et ve canlıya al";
 const scoped=raw+'\nGitHub deposu: '+repository;
 const receipts=[...githubReceipt('github_read_file',{ok:true,value:{repository,path:paths[0],ref:'main',sha:blobSha}}),...githubReceipt('github_develop',{ok:true,value:{action:'branch',repository,branch,fromSha:blobSha}}),...githubReceipt('github_develop',{ok:true,value:{action:'file',repository,branch,path:paths[0],verified:true,blobSha,commitSha}})];
 const prior={status:'interrupted',taskDigest:developmentTaskDigest(scoped),pending:[],receipts,broadPlan:{repository,branch,paths}};
 expect(exactBroadContinuation('Devam et',[raw,'Devam et'],[repository],prior)).toBe(scoped);
 expect(exactBroadContinuation('Devam et',[raw,'Başka görev'],[repository],prior)).toBe('Devam et');
 expect(exactBroadContinuation('Devam et',[raw],[],prior)).toBe('Devam et');
 expect(exactBroadContinuation('Devam et',[raw],[repository],{...prior,pending:[{}]})).toBe('Devam et');
 expect(exactBroadContinuation('Devam et',[raw],[repository],{...prior,status:'running'})).toBe('Devam et');
 expect(exactBroadContinuation('Devam et',[raw],[repository],{...prior,status:'running'},true)).toBe(scoped);
});
