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
