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
