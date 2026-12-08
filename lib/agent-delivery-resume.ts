import {createHash} from 'node:crypto';
import {initialRequestedFileTarget,requestedFileList,retakePreflightPaths,naturalBroadDevelopmentRepository,verifiedCreatedFeatureBranch,bareDevelopmentContinuation,resolveNamedBroadDevelopmentRequest,type BroadDevelopmentPlan,type GitHubReceipt} from './github-run-evidence.ts';

import {releasePathAllowed} from './github-agent-release.ts';
const HAFIZE='umitalgan061-sudo/hafize';
export type ResumeFile={path:string;blobSha:string;commitSha:string};
type ResumePrior={status:string;pending:readonly unknown[];receipts:readonly GitHubReceipt[];taskDigest?:string;resumeFiles?:readonly ResumeFile[];broadPlan?:BroadDevelopmentPlan};
const SHA=/^[a-f0-9]{40}$/;
export function developmentTaskDigest(request:unknown):string{
 if(typeof request!=='string'||request.length>64_000)return '';
 const scoped=Boolean(initialRequestedFileTarget(request,new Set())),broad=retakePreflightPaths(request,true).length>0;
 const hafize=naturalBroadDevelopmentRepository(request)?.toLowerCase()===HAFIZE;
 if(!scoped&&!broad&&!hafize)return '';
 return createHash('sha256').update(scoped?'hafize-scoped-development-v1\0':broad?'hafize-retake-broad-v1\0':'hafize-self-broad-v1\0').update(request).digest('hex');
}
/** An expired remote lease alone is not authority. A fresh authenticated
 * continuation of the exact task with no pending mutation may claim it via
 * the existing journal CAS. A competing old writer must persist intent
 * with that same CAS before dispatch; stale sessions therefore fail closed. */
export function canResumeExpiredScopedTask(request:unknown,prior:ResumePrior|null|undefined,continuing:boolean):boolean{
 const digest=developmentTaskDigest(request);
 return Boolean(initialRequestedFileTarget(request,new Set())&&continuing&&digest&&prior?.status==='running'&&prior.taskDigest===digest&&prior.pending.length===0);
}
/** Only server-held, same-task verified file evidence is eligible. A browser
 * backup or model statement is never a resume authorization. No release
 * receipts are inherited, and pending mutations must be reconciled first. */
export function resumeFileCandidates(request:unknown,prior:ResumePrior|null|undefined,continuing:boolean):ResumeFile[]{
 const target=initialRequestedFileTarget(request,new Set()),digest=developmentTaskDigest(request);
 if(!continuing||!target||!digest||!prior||prior.taskDigest!==digest||prior.pending.length||!['interrupted','incomplete','running'].includes(prior.status))return [];
 const paths=new Set(requestedFileList(request)),byPath=new Map<string,ResumeFile>();
 const add=(row:ResumeFile)=>{if(paths.has(row.path)&&SHA.test(row.blobSha)&&SHA.test(row.commitSha))byPath.set(row.path,row);};
 for(const row of prior.resumeFiles??[])add(row);
 for(const row of prior.receipts){
  if(row.kind!=='file'||row.repository!==target.repository||row.branch!==target.branch||!row.path||!row.blobSha||!row.commitSha)continue;
  add({path:row.path,blobSha:row.blobSha,commitSha:row.commitSha});
 }
 return [...byPath.values()].slice(0,32);
}
/** A new immutable, full-blob read must match the recorded candidate.
 * An externally changed or deleted file returns to the edit queue. */
export function verifiedResumeReceipt(request:unknown,file:ResumeFile,snapshot:{sha:string}|null):GitHubReceipt|null{
 const target=initialRequestedFileTarget(request,new Set());
 if(!target||!requestedFileList(request).includes(file.path)||snapshot?.sha!==file.blobSha||!SHA.test(file.blobSha)||!SHA.test(file.commitSha))return null;
 return {tool:'github_develop',kind:'file',repository:target.repository,branch:target.branch,path:file.path,blobSha:file.blobSha,commitSha:file.commitSha,resumed:true,line:target.repository+' — '+file.path+'; önceki [commit '+file.commitSha+'](https://github.com/'+target.repository+'/commit/'+file.commitSha+'); blob '+file.blobSha+' (bu tur güncel daldan tekrar doğrulandı; yeni commit değil).'};
}

/** Server-held terminal broad tasks only. Do not inherit release decisions,
 * running leases, uncertain mutations, external scopes or a different request.
 * The caller must verify exact branch head and every saved blob afresh. */
export function retakeBroadResumeCandidate(request:unknown,prior:ResumePrior|null|undefined,continuing:boolean){
 const paths=retakePreflightPaths(request,true),digest=developmentTaskDigest(request);
 if(!paths.length||!digest||!continuing||!prior||prior.taskDigest!==digest||prior.pending.length||!['incomplete','interrupted'].includes(prior.status))return null;
 const branch=verifiedCreatedFeatureBranch(prior.receipts);
 if(!branch||branch.repository!=='umitalgan061-sudo/retake'||prior.receipts.some(r=>['pull','merge','dispatch'].includes(r.kind)))return null;
 const branchReceipt=prior.receipts.find(r=>r.kind==='branch'&&r.repository===branch.repository&&r.branch===branch.branch);
 const writes=prior.receipts.filter(r=>r.kind==='file');
 if(!branchReceipt||!writes.length||writes.some(r=>r.repository!==branch.repository||r.branch!==branch.branch||!r.path||!paths.includes(r.path)||!SHA.test(r.blobSha??'')||!SHA.test(r.commitSha??'')))return null;
 const files=[...new Map(writes.map(r=>[r.path!,r])).values()];
 return {...branch,paths,head:writes.at(-1)!.commitSha!,branchReceipt,files};
}
/** Server-created plan metadata, never a client resume token or write grant.
 * Restrict this recovery lane to the existing self-release source scope. */
export function validHafizeBroadPlan(value:unknown):value is BroadDevelopmentPlan{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as BroadDevelopmentPlan;
 return Object.keys(p).length===3&&p.repository===HAFIZE&&typeof p.branch==='string'&&/^hafize\/auto-[a-z0-9][a-z0-9._-]{0,100}$/.test(p.branch)&&!p.branch.includes('..')&&!p.branch.endsWith('.lock')&&Array.isArray(p.paths)&&p.paths.length>=2&&p.paths.length<=6&&new Set(p.paths).size===p.paths.length&&p.paths.every(path=>typeof path==='string'&&path.length<=400&&releasePathAllowed(HAFIZE,path));
}
export function hafizeBroadResumeCandidate(request:unknown,prior:ResumePrior|null|undefined,continuing:boolean,expiredLease=false){
 const digest=developmentTaskDigest(request);
 if(!continuing||!digest||naturalBroadDevelopmentRepository(request)?.toLowerCase()!==HAFIZE||!prior||prior.taskDigest!==digest||prior.pending.length||!validHafizeBroadPlan(prior.broadPlan)||!(['interrupted','incomplete'].includes(prior.status)||expiredLease&&prior.status==='running'))return null;
 const plan=prior.broadPlan;
 const branch=verifiedCreatedFeatureBranch(prior.receipts);
 if(!branch||branch.repository!==plan.repository||branch.branch!==plan.branch||prior.receipts.some(r=>['pull','merge','dispatch'].includes(r.kind)||r.liveVerified))return null;
 const branchReceipt=prior.receipts.find(r=>r.kind==='branch'&&r.repository===plan.repository&&r.branch===plan.branch);
 const writes=prior.receipts.filter(r=>r.kind==='file');
 if(!branchReceipt||!writes.length||writes.some(r=>r.repository!==plan.repository||r.branch!==plan.branch||!r.path||!plan.paths.includes(r.path)||!SHA.test(r.blobSha??'')||!SHA.test(r.commitSha??'')))return null;
 const files=[...new Map(writes.map(r=>[r.path!,r])).values()];
 return {...plan,head:writes.at(-1)!.commitSha!,branchReceipt,files};
}
export function verifiedBroadResumeReceipt(candidate:NonNullable<ReturnType<typeof retakeBroadResumeCandidate>>,file:GitHubReceipt,snapshot:{sha:string}|null):GitHubReceipt|null{
 if(!candidate.files.includes(file)||snapshot?.sha!==file.blobSha)return null;
 return {...file,resumed:true,line:candidate.repository+' — '+file.path+'; önceki commit '+file.commitSha+' (güncel daldan tam blob doğrulandı; yeni commit değil).'};
}

/** Conversation text can identify a candidate task, but only matching
 * authenticated journal evidence permits recovering its source plan.
 * Never treat a bare continuation as new release authorization. */
export function exactBroadContinuation(request:unknown,previous:readonly unknown[],allowed:readonly string[],prior:ResumePrior|null|undefined,expiredLease=false):unknown{
 if(!bareDevelopmentContinuation(request)||!prior)return request;
 const last=previous.slice(-32).reverse().find(item=>!bareDevelopmentContinuation(item));
 const candidate=resolveNamedBroadDevelopmentRequest(last,allowed);
 const repository=naturalBroadDevelopmentRepository(candidate);
 if(!repository||!allowed.some(repo=>repo.toLowerCase()===repository.toLowerCase()))return request;
 return hafizeBroadResumeCandidate(candidate,prior,true,expiredLease)||retakeBroadResumeCandidate(candidate,prior,true)?candidate:request;
}
