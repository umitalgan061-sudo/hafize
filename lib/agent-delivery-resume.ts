import {createHash} from 'node:crypto';
import {initialRequestedFileTarget,requestedFileList,type GitHubReceipt} from './github-run-evidence.ts';

export type ResumeFile={path:string;blobSha:string;commitSha:string};
type ResumePrior={status:string;pending:readonly unknown[];receipts:readonly GitHubReceipt[];taskDigest?:string;resumeFiles?:readonly ResumeFile[]};
const SHA=/^[a-f0-9]{40}$/;
export function developmentTaskDigest(request:unknown):string{
 if(typeof request!=='string'||request.length>64_000||!initialRequestedFileTarget(request,new Set()))return '';
 return createHash('sha256').update('hafize-scoped-development-v1\0').update(request).digest('hex');
}
/** An expired remote lease alone is not authority. A fresh authenticated
 * continuation of the exact task with no pending mutation may claim it via
 * the existing journal CAS. A competing old writer must persist intent
 * with that same CAS before dispatch; stale sessions therefore fail closed. */
export function canResumeExpiredScopedTask(request:unknown,prior:ResumePrior|null|undefined,continuing:boolean):boolean{
 const digest=developmentTaskDigest(request);
 return Boolean(continuing&&digest&&prior?.status==='running'&&prior.taskDigest===digest&&prior.pending.length===0);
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
