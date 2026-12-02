import type {createGitHubAppCiReader} from './github-app-ci.ts';
import type {GitHubReceipt} from './github-run-evidence.ts';
type Reader=Pick<ReturnType<typeof createGitHubAppCiReader>,'runs'|'jobs'>;
type Stage='success'|'failure'|'skipped'|'cancelled'|'pending'|'unknown';
type Evidence={sha:string;runUrl:string|null;install:Stage;build:Stage;tests:Stage;verified:boolean};
const stage=(s:unknown):Stage=>s==='success'||s==='failure'||s==='skipped'||s==='cancelled'?s:s==='queued'||s==='in_progress'||s==='waiting'||s==='pending'?'pending':'unknown';
export function verificationCommit(receipts:readonly GitHubReceipt[],repository:string,branch:string):string|null{
 return [...receipts].reverse().find(r=>r.kind==='file'&&!r.resumed&&r.repository===repository&&r.branch===branch&&typeof r.commitSha==='string'&&/^[a-f0-9]{40}$/.test(r.commitSha))?.commitSha??null;
}
export async function verifyIsolatedProject(reader:Reader,repository:string,branch:string,sha:string):Promise<Evidence>{
 const out:Evidence={sha,runUrl:null,install:'unknown',build:'unknown',tests:'unknown',verified:false};
 if(!/^[a-f0-9]{40}$/.test(sha))return out;
 try{
  const response=await reader.runs({repository,branch,sha,limit:10});
  const run=response.runs.find(r=>r.name==='Isolated project verification'&&r.headSha===sha&&r.branch===branch);
  if(!run)return out;
  out.runUrl=run.htmlUrl;
  const jobs=await reader.jobs({repository,runId:run.id,includeSteps:true});
  const job=jobs.jobs.find(j=>j.name==='kale-muhafizi-ar');
  if(!job)return out;
  const step=(name:string)=>{
   const row=job.steps?.find(s=>s.name===name);
   return row?stage(row.status==='completed'?row.conclusion:row.status):'unknown';
  };
  out.install=step('Install project dependencies without lifecycle scripts');
  out.build=step('Real project production build');
  out.tests=step('Real project regression tests (nonempty)');
  out.verified=run.status==='completed'&&run.conclusion==='success'&&job.conclusion==='success'&&out.install==='success'&&out.build==='success'&&out.tests==='success';
 }catch{/* No CI proof is safer than an invented success. */}
 return out;
}
export function projectVerificationText(e:Evidence){
 const label:Record<Stage,string>={success:'başarılı',failure:'başarısız',skipped:'atlanmış',cancelled:'iptal',pending:'devam ediyor',unknown:'doğrulanmadı'};
 return 'Oyun CI — kesin commit '+e.sha+': bağımlılık kurulumu '+label[e.install]+', üretim derlemesi '+label[e.build]+', regresyon testleri '+label[e.tests]+'.'+(e.runUrl?' [CI kaydı]('+e.runUrl+').':' Henüz bu commit için eşleşen CI kaydı doğrulanmadı.')+(e.verified?' Üç aşama da doğrulandı.':' Oyun testi başarılı sayılmadı.')+' Gerçek kamera/cihaz davranışı ayrıca test edilmelidir.';
}

export async function verifyPracticePythonCI(reader:Reader,repository:string,branch:string,sha:string):Promise<{status:Stage;runUrl:string|null}>{
 const unknown={status:'unknown' as const,runUrl:null};
 if(!/^[a-f0-9]{40}$/.test(sha))return unknown;
 try{
  const response=await reader.runs({repository,branch,sha,limit:10});
  const runs=response.runs.filter(r=>r.name==='Core tests'&&r.headSha===sha&&r.branch===branch).sort((a,b)=>b.id-a.id);
  const run=runs[0];if(!run)return unknown;
  const runUrl=run.htmlUrl;
  if(run.status!=='completed')return {status:stage(run.status),runUrl};
  if(run.conclusion!=='success')return {status:stage(run.conclusion),runUrl};
  const result=await reader.jobs({repository,runId:run.id,includeSteps:true});
  const job=result.jobs.find(j=>j.name==='test');
  if(!job||job.conclusion!=='success')return {status:job?stage(job.conclusion):'unknown',runUrl};
  const required=['python -m pyflakes app.py core.py tests','python -m unittest discover -s tests -v','python -m compileall -q app.py core.py'];
  const passed=required.every(name=>job.steps?.some(x=>(x.name===name||x.name==='Run '+name)&&x.status==='completed'&&x.conclusion==='success'));
  return {status:passed?'success':'unknown',runUrl};
 }catch{return unknown;}
}

/** Bounded read-only verification of the same immutable commit. Never
 * dispatch or replay a job, and never retry a terminal failed result. */
export async function awaitPracticePythonCI(reader:Reader,repository:string,branch:string,sha:string,signal:AbortSignal,{maxChecks=5,intervalMs=12000,wait=async(ms:number,signal:AbortSignal)=>{await new Promise<void>(resolve=>{if(signal.aborted){resolve();return;}const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};const timer=setTimeout(finish,ms);signal.addEventListener('abort',finish,{once:true});});}}={}):Promise<Awaited<ReturnType<typeof verifyPracticePythonCI>>>{
 let result:Awaited<ReturnType<typeof verifyPracticePythonCI>>={status:'unknown',runUrl:null};
 if(!/^[a-f0-9]{40}$/.test(sha)||signal.aborted)return result;
 const checks=Math.min(5,Math.max(1,Number.isFinite(maxChecks)?Math.floor(maxChecks):1));
 for(let i=0;i<checks&&!signal.aborted;i++){
  result=await verifyPracticePythonCI(reader,repository,branch,sha);
  if(signal.aborted)return {status:'unknown',runUrl:result.runUrl};
  if(result.status!=='pending'&&result.status!=='unknown')break;
  if(i+1<checks)await wait(Math.min(12000,Math.max(0,Number.isFinite(intervalMs)?intervalMs:12000)),signal);
 }
 return signal.aborted?{status:'unknown',runUrl:result.runUrl}:result;
}
