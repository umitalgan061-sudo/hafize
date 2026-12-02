import {expect,it,vi} from 'vitest';
import {collectGameCiEvidence} from './agent-scoped-ci-evidence.ts';
const repository='umitalgan061-sudo/kale-muhafizi-ar',branch='import/pr-1151',sha='a'.repeat(40);
const signal=new AbortController().signal;
function fixture(success=false){
 return vi.fn(async (raw:unknown)=>{
  const args=raw as Record<string,unknown>;
  expect(args.repository).toBe(repository);
  if(args.action==='commits')return {repository,ref:branch,commits:[{sha}]};
  if(args.action==='checks')return {repository,sha,runs:[{id:3,headSha:'b'.repeat(40),workflowPath:'.github/workflows/quality.yml',status:'completed',conclusion:'success'},{id:2,headSha:sha,workflowPath:'.github/workflows/quality.yml',status:'completed',conclusion:success?'success':'failure'}]};
  if(args.action==='jobs')return {repository,runId:2,totalCount:2,jobs:[{id:10,name:'build-and-physics',status:'completed',conclusion:'success'},{id:11,name:'mobile-browser',status:'completed',conclusion:success?'success':'failure'}]};
  expect(args).toEqual({action:'job_failure',repository,sha,runId:2,jobId:11});
  return {repository,sha,runId:2,jobId:11,findings:[{code:'TIMEOUT',path:'scripts/browser-smoke.mjs',line:27,column:14,timeoutMs:30000},{code:'arbitrary raw message'},{code:'TYPE_ERROR',path:'../private.js'}]};
 });
}
it('collects failed current branch diagnostics, not newer unrelated successes',async()=>{
 const inspect=fixture();
 const out=await collectGameCiEvidence(inspect,repository,branch,signal);
 expect(out).toMatchObject({sha,runId:2,status:'failure',verified:false,failedJobs:[{jobId:11,diagnosticAvailable:true,findings:[{code:'TIMEOUT',path:'scripts/browser-smoke.mjs',line:27,column:14,timeoutMs:30000},{code:'TYPE_ERROR'}]}]});
 expect(JSON.stringify(out)).not.toContain('private.js');
 expect(JSON.stringify(out)).not.toContain('arbitrary raw message');
 expect(inspect).toHaveBeenCalledTimes(4);
});
it('requires both exact game jobs to succeed and refuses changed heads or wrong scope',async()=>{
 const inspect=fixture(true);
 expect(await collectGameCiEvidence(inspect,repository,branch,signal,sha)).toMatchObject({verified:true,status:'success'});
 expect(await collectGameCiEvidence(inspect,repository,branch,signal,'b'.repeat(40))).toMatchObject({verified:false});
 const before=inspect.mock.calls.length;
 expect(await collectGameCiEvidence(inspect,repository,'main',signal)).toMatchObject({verified:false});
 expect(inspect).toHaveBeenCalledTimes(before);
});
