type Row=Record<string,unknown>;
const obj=(v:unknown):Row=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:{};
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.map(obj):[];
const validSha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/i.test(v);
const id=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
type Inspect=(args:unknown,signal?:AbortSignal)=>Promise<unknown>;
const game='umitalgan061-sudo/kale-muhafizi-ar';
const branchName='import/pr-1151';
export function independentGameScope(repository:unknown,branch:unknown):boolean{
 return typeof repository==='string'&&repository.toLowerCase()===game&&branch===branchName;
}
const safeCodes=new Set(['TIMEOUT','ASSERTION_FAILED','MODULE_NOT_FOUND','SYNTAX_ERROR','UNDEFINED_NAME','TYPE_ERROR','NONZERO_EXIT']);
function finding(value:Row){
 if(typeof value.code!=='string'||!safeCodes.has(value.code))return null;
 const path=typeof value.path==='string'&&/^[A-Za-z0-9_./-]{1,240}$/.test(value.path)&&!value.path.split('/').some(p=>!p||p==='.'||p==='..'||p.startsWith('.'))&&!/(secret|token|credential|private[-_]?key|password|auth)/i.test(value.path)?value.path:undefined;
 const n=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=10000000?v:undefined;
 return {code:value.code,...(path?{path,line:n(value.line),column:n(value.column)}:{}),timeoutMs:n(value.timeoutMs),exitCode:n(value.exitCode)};
}
/** Read-only evidence for the known independent game's exact branch head.
 * Never use a prior failed SHA as proof of current CI, or accept raw logs. */
export async function collectGameCiEvidence(inspect:Inspect,repository:string,branch:string,signal:AbortSignal,expectedSha?:string){
 const unavailable={sha:null,runId:null,status:'unverified',verified:false,failedJobs:[] as {jobId:number;findings:ReturnType<typeof finding>[];diagnosticAvailable:boolean}[]};
 if(!independentGameScope(repository,branch))return unavailable;
 try{
  signal.throwIfAborted();
  const head=obj(await inspect({action:'commits',repository,ref:branch,limit:1},signal));
  const sha=rows(head.commits)[0]?.sha;
  if(head.repository!==repository||head.ref!==branch||!validSha(sha)||(expectedSha&&sha!==expectedSha))return unavailable;
  const result=obj(await inspect({action:'checks',repository,sha},signal));
  if(result.repository!==repository||result.sha!==sha)return {...unavailable,sha};
  const run=rows(result.runs).filter(r=>r.headSha===sha&&r.workflowPath==='.github/workflows/quality.yml'&&id(r.id)).sort((a,b)=>Number(b.id)-Number(a.id))[0];
  if(!run||!id(run.id))return {...unavailable,sha};
  const runId=run.id;
  if(run.status!=='completed')return {...unavailable,sha,runId,status:'pending'};
  const jobResult=obj(await inspect({action:'jobs',repository,runId},signal));
  if(jobResult.repository!==repository||jobResult.runId!==runId)return {...unavailable,sha,runId};
  const jobs=rows(jobResult.jobs);
  const complete=jobResult.totalCount===jobs.length&&jobs.length>0&&jobs.every(j=>j.status==='completed');
  const verified=complete&&run.conclusion==='success'&&jobs.every(j=>j.conclusion==='success')&&['build-and-physics','mobile-browser'].every(name=>jobs.some(j=>j.name===name&&j.conclusion==='success'));
  const failedJobs=await Promise.all(jobs.filter(j=>j.status==='completed'&&j.conclusion==='failure'&&id(j.id)).slice(0,2).map(async j=>{
   const jobId=Number(j.id);
   try{
    const evidence=obj(await inspect({action:'job_failure',repository,sha,runId,jobId},signal));
    if(evidence.repository!==repository||evidence.sha!==sha||evidence.runId!==runId||evidence.jobId!==jobId)return {jobId,findings:[],diagnosticAvailable:false};
    return {jobId,findings:rows(evidence.findings).slice(0,24).map(finding).filter(Boolean),diagnosticAvailable:true};
   }catch{return {jobId,findings:[],diagnosticAvailable:false};}
  }));
  return {sha,runId,status:verified?'success':run.conclusion==='failure'?'failure':'unverified',verified,failedJobs};
 }catch{return unavailable;}
}
