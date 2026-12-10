import {normalizeTaskProgress} from '../public/typed/agent-task-progress.ts';
import {developmentTaskDigest} from './agent-delivery-resume.ts';
import {initialRequestedFileTarget,requestedFileList} from './github-run-evidence.ts';
import {functionalReviewSourcePath} from './agent-functional-delta.ts';
import {isPackageManifest,packageVersionRepairRequested} from './agent-package-repair.ts';
import {containsPlaintextCredential} from './plaintext-credential-policy.ts';

export const SCOPED_JOB_MAX_MS=3*60*60_000;
export const SCOPED_JOB_MAX_RESTARTS=8;
// Empty queue polls consume a remote Redis command even when no work exists.
export const SCOPED_JOB_POLL_MS=120_000;
export type ScopedJob={request:string;model:string;sessionId:string;createdAt:number;deadline:number;restarts:number};
type JobSnapshot={progress?:unknown;status:string;pending:readonly unknown[];taskDigest?:string;autoJob?:ScopedJob;receipts?:readonly {kind:string;repository?:string;branch?:string;path?:string;commitSha?:string;blobSha?:string}[];resumeFiles?:readonly {path:string;commitSha:string;blobSha:string}[]};
export type ScopedWorkerMode='embedded'|'web'|'worker'|'off';
export function scopedWorkerMode(value:unknown):ScopedWorkerMode{
 return value==='web'||value==='worker'||value==='off'?value:'embedded';
}
const normalize=(s:string)=>s.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
/** Only explicit existing-branch source edits with an explicit prohibition
 * on release and new branch/PR. Do not store attachments, memory, tokens,
 * model messages, tool calls or arbitrary task descriptions. */
export function scopedJobRequest(request:unknown):request is string{
 if(typeof request!=='string'||request.length>16000||containsPlaintextCredential(request)||!initialRequestedFileTarget(request,new Set()))return false;
 const paths=requestedFileList(request);
 if(paths.length<1||paths.length>16||!paths.every(path=>functionalReviewSourcePath(path)||(isPackageManifest(path)&&packageVersionRepairRequested(request))))return false;
 const s=normalize(request);
 return /\b(?:yeni dal veya pr olusturma|no new branch or pr|do not create (?:a )?new branch or pr)\b/.test(s)&&
  /\b(?:merge ve canli yayin yapma|merge ve canliya alma|do not merge or deploy)\b/.test(s)&&
  !/\b(?:merge et|canliya al|deploy et|pr olustur|pr ac|publish|merge and deploy)\b/.test(s);
}
export function validScopedJob(value:unknown,digest:unknown):value is ScopedJob{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const j=value as ScopedJob;
 return Object.keys(j).length===6&&scopedJobRequest(j.request)&&developmentTaskDigest(j.request)===digest&&typeof j.model==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,259}$/.test(j.model)&&typeof j.sessionId==='string'&&/^[a-f0-9]{64}$/.test(j.sessionId)&&Number.isSafeInteger(j.createdAt)&&j.createdAt>=0&&Number.isSafeInteger(j.deadline)&&j.deadline>j.createdAt&&j.deadline-j.createdAt<=SCOPED_JOB_MAX_MS&&Number.isSafeInteger(j.restarts)&&j.restarts>=0&&j.restarts<=SCOPED_JOB_MAX_RESTARTS;
}
export function createScopedJob(request:unknown,model:string,sessionId:string,now=Date.now(),timeout=SCOPED_JOB_MAX_MS):ScopedJob|null{
 if(!scopedJobRequest(request))return null;
 const job={request,model,sessionId,createdAt:now,deadline:now+Math.min(SCOPED_JOB_MAX_MS,Math.max(1,timeout)),restarts:0};
 return validScopedJob(job,developmentTaskDigest(request))?job:null;
}
/** Pending writes are never automatically replayed. A bounded restart is
 * eligible only from an interrupted/expired running record with exact job
 * metadata. Completed, incomplete and cancelled jobs are terminal. */
export function jobMayResume(snapshot:JobSnapshot|null|undefined,now=Date.now()):boolean{
 const j=snapshot?.autoJob;
 return Boolean(snapshot&&j&&validScopedJob(j,snapshot.taskDigest)&&!snapshot.pending.length&&['running','interrupted'].includes(snapshot.status)&&j.deadline>now&&j.restarts<SCOPED_JOB_MAX_RESTARTS);
}
/** Only allow known temporary infrastructure failures to enqueue the same
 * authenticated scoped job. The journal still fences pending writes, expiry,
 * changed scope and restart count. Never retry cancellation or access errors. */
export function scopedInterruptionMayResume(snapshot:JobSnapshot|null|undefined,abortReason:unknown,diagnostic:unknown,now=Date.now()):boolean{
 if(!jobMayResume(snapshot,now))return false;
 if(abortReason==='AGENT_TURN_CANCELLED')return false;
 if(abortReason==='AGENT_TURN_SERVER_SHUTDOWN')return true;
 if(abortReason!==undefined&&abortReason!==null)return false;
 return typeof diagnostic==='string'&&/^(?:setup|model_round|execution): (?:NVIDIA_CHAT_ERROR|MODEL_ROUND_FAILED|AGENT_SETUP_FAILED|AGENT_EXECUTION_FAILED) \(HTTP (?:502|503|504)\)$/.test(diagnostic);
}
export function jobQueueScore(snapshot:JobSnapshot,leaseUntil:number,now=Date.now()):number{
 if(!jobMayResume(snapshot,now))return -1;
 return snapshot.status==='running'?leaseUntil:now;
}
export function nextJobAttempt(snapshot:JobSnapshot,now=Date.now()):ScopedJob|null{
 return jobMayResume(snapshot,now)?{...snapshot.autoJob!,restarts:snapshot.autoJob!.restarts+1}:null;
}
export function publicJobSnapshot<T extends JobSnapshot>(snapshot:T,queued:boolean){
 const {autoJob,...publicSnapshot}=snapshot;
 const progress=normalizeTaskProgress(snapshot.progress);
 const target=autoJob?initialRequestedFileTarget(autoJob.request,new Set()):null;
 const paths=autoJob?requestedFileList(autoJob.request):[];
 const completed=new Set((snapshot.receipts??[]).filter(r=>r.kind==='file'&&r.repository===target?.repository&&r.branch===target?.branch&&r.path&&paths.includes(r.path)&&/^[a-f0-9]{40}$/.test(r.commitSha??'')&&/^[a-f0-9]{40}$/.test(r.blobSha??'')).map(r=>r.path));
 // Resume candidates are not counted until re-read in this turn.
 return {...publicSnapshot,...(queued?{status:'running' as const,queued:true,workerRestarts:autoJob?.restarts??0}:{}),...(autoJob?{automaticRecovery:true,startedAt:autoJob.createdAt,totalFiles:paths.length,completedFiles:completed.size}: progress?.totalFiles!==undefined&&progress.completedFiles!==undefined?{totalFiles:progress.totalFiles,completedFiles:progress.completedFiles}:{})};
}
