import {it,expect,vi} from 'vitest';
import {createGitHubAppCiReader} from './github-app-ci.ts';
import {verifyIsolatedProject,verificationCommit,projectVerificationText,verifyPracticePythonCI,awaitPracticePythonCI} from './agent-project-verification.ts';
import type {GitHubReceipt} from './github-run-evidence.ts';
const repository='owner/game',branch='hafize/auto-game',sha='a'.repeat(40),old='b'.repeat(40);
const steps=['Install project dependencies without lifecycle scripts','Real project production build','Real project regression tests (nonempty)'];
function fake({head=sha,workflow='Isolated project verification',conclusion='success',stepConclusions=['success','success','success'],status='completed'}={}){
 const fetchImpl=vi.fn(async(input:URL|RequestInfo)=>{
  const url=new URL(String(input));
  if(url.pathname.endsWith('/runs')){
   expect(url.searchParams.get('head_sha')).toBe(sha);expect(url.searchParams.get('branch')).toBe(branch);
   return Response.json({workflow_runs:[{id:10,name:workflow,head_sha:head,head_branch:branch,status,conclusion}]});
  }
  return Response.json({jobs:[{id:11,name:'kale-muhafizi-ar',status,conclusion,steps:steps.map((name,i)=>({name,status,conclusion:stepConclusions[i]}))}]});
 });
 return createGitHubAppCiReader({allowedRepositories:[repository],fetchImpl});
}
it('accepts only the exact isolated project run with all nonempty steps passed',async()=>{
 const e=await verifyIsolatedProject(fake(),repository,branch,sha);
 expect(e).toMatchObject({verified:true,install:'success',build:'success',tests:'success'});
 expect(projectVerificationText(e)).toContain('Üç aşama da doğrulandı');
});
it('does not mistake stale, root or skipped project checks for a successful game test',async()=>{
 for(const reader of [fake({head:old}),fake({workflow:'Hafize quality'}),fake({stepConclusions:['failure','skipped','skipped'],conclusion:'failure'}),fake({stepConclusions:['success','success','skipped']}),fake({status:'in_progress'})]){
  const e=await verifyIsolatedProject(reader,repository,branch,sha);expect(e.verified).toBe(false);
  expect(projectVerificationText(e)).toContain('Oyun testi başarılı sayılmadı');
 }
});
it('uses only the newest verified new file commit on the authorized branch',()=>{
 const row={kind:'file',repository,branch,path:'game/a.js',tool:'github_develop',line:'verified',commitSha:sha} as GitHubReceipt;
 expect(verificationCommit([row,{...row,commitSha:old,resumed:true},{...row,commitSha:old,branch:'other'}],repository,branch)).toBe(sha);
 expect(verificationCommit([{...row,resumed:true}],repository,branch)).toBeNull();
});

it('requires exact Python workflow and all actual static, unittest and compile steps',async()=>{
 const good=['Run python -m pyflakes app.py core.py tests','Run python -m unittest discover -s tests -v','Run python -m compileall -q app.py core.py'];
 const reader=(names:string[],head=sha,status='completed')=>createGitHubAppCiReader({allowedRepositories:[repository],fetchImpl:vi.fn(async(input:URL|RequestInfo)=>{
  if(new URL(String(input)).pathname.endsWith('/runs'))return Response.json({workflow_runs:[{id:10,name:'Core tests',head_sha:head,head_branch:branch,status,conclusion:'success'}]});
  return Response.json({jobs:[{id:11,name:'test',status:'completed',conclusion:'success',steps:names.map(name=>({name,status:'completed',conclusion:'success'}))}]});
 })});
 expect((await verifyPracticePythonCI(reader(good),repository,branch,sha)).status).toBe('success');
 expect((await verifyPracticePythonCI(reader(good.slice(1)),repository,branch,sha)).status).toBe('unknown');
 expect((await verifyPracticePythonCI(reader(good,old),repository,branch,sha)).status).toBe('unknown');
 expect((await verifyPracticePythonCI(reader(good,sha,'in_progress'),repository,branch,sha)).status).toBe('pending');
});

it('follows only the exact immutable commit until its CI result is observed, without dispatch',async()=>{
 let polls=0;
 const reader=createGitHubAppCiReader({allowedRepositories:[repository],fetchImpl:vi.fn(async(input:URL|RequestInfo)=>{
  const url=new URL(String(input));
  if(url.pathname.endsWith('/runs')){
   expect(url.searchParams.get('head_sha')).toBe(sha);
   const status=++polls===1?'queued':'completed';
   return Response.json({workflow_runs:[{id:10,name:'Core tests',head_sha:sha,head_branch:branch,status,conclusion:status==='completed'?'failure':null}]});
  }
  throw Error('must not read jobs for failed run');
 })});
 const wait=vi.fn(async()=>{});
 expect((await awaitPracticePythonCI(reader,repository,branch,sha,new AbortController().signal,{wait})).status).toBe('failure');
 expect(polls).toBe(2);expect(wait).toHaveBeenCalledTimes(1);
 const controller=new AbortController();controller.abort();
 expect((await awaitPracticePythonCI(reader,repository,branch,sha,controller.signal,{wait})).status).toBe('unknown');
 expect(polls).toBe(2);
});
