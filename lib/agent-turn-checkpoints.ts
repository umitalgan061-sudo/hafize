import type {DatabaseSync} from 'node:sqlite';
import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {bareDevelopmentContinuation,type BroadDevelopmentPlan,type GitHubReceipt} from './github-run-evidence.ts';
import {validHafizeBroadPlan} from './agent-delivery-resume.ts';
import {validScopedJob,type ScopedJob} from './agent-scoped-job.ts';
import {normalizeTaskProgress,type TaskProgress} from '../public/typed/agent-task-progress.ts';

type Cipher={encrypt(plain:string):string;decrypt(sealed:string):string};
type State='running'|'answered'|'incomplete'|'interrupted'|'cancelled';
export type Pending={tool:string;repository:string;operation:string;branch:string;path:string;sha:string;number:number|null;expectedBlob?:string;preparedBranch?:string;target?:'render'|'firebase'|'cloudflare'};
type ResumeFile={path:string;blobSha:string;commitSha:string};
type Body={receipts:GitHubReceipt[];pending:Pending[];answer:string;taskDigest?:string;resumeFiles?:ResumeFile[];autoJob?:ScopedJob;progress?:TaskProgress;broadPlan?:BroadDevelopmentPlan};
type Row={id:string;owner_id:string;conversation_id:string;status:State;body_enc:string;updated_at:number;created_at:number};
const ID=/^[a-zA-Z0-9_-]{1,120}$/;
const REPO=/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const PATH=/^[a-zA-Z0-9_.\/-]{1,400}$/;
const SHA=/^[a-f0-9]{40}$/i;
const MAX_RECEIPTS=100;
const MAX_PENDING=20;
const DAY=24*60*60*1000;
const safe=(v:unknown,p:RegExp)=>typeof v==='string'&&p.test(v)?v:'';
export const isAgentTurnId=(v:unknown):v is string=>typeof v==='string'&&ID.test(v);
export const durableGitHubTools=new Set(['github_read_file','github_inspect','github_develop','github_release','project_health','runtime_status','web_search','web_page_read']);
export const mutationTools=new Set(['github_develop','github_release']);
// A rejected sibling has never been dispatched. Do not consume its tool
// fingerprint or journal an uncertain write. True pending writes still fence
// every mutation until authoritative reconciliation.
export function durableMutationGate(names:readonly string[],index:number,pending:boolean):'GITHUB_MUTATION_DEFERRED'|'GITHUB_MUTATION_RECONCILIATION_REQUIRED'|null{
 if(!mutationTools.has(names[index]??''))return null;
 if(pending)return 'GITHUB_MUTATION_RECONCILIATION_REQUIRED';
 return index===names.findIndex(name=>mutationTools.has(name))?null:'GITHUB_MUTATION_DEFERRED';
}
export function continuationRequested(value:unknown):boolean{
 const s=typeof value==='string'?value.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i'):'';
 return bareDevelopmentContinuation(value)||/\b(?:devam et|kaldigin yerden|tamamla|durma|continue|resume)\b/.test(s);
}
export function mutationIntent(tool:string,args:unknown):Pending|null{
 if(!mutationTools.has(tool))return null;
 let o:Record<string,unknown>={};
 try{const parsed=typeof args==='string'?JSON.parse(args):args;if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))o=parsed as Record<string,unknown>;}catch{}
 return {tool,repository:safe(o.repository,REPO),operation:safe(o.operation??o.action,/^[a-z_]{1,30}$/),branch:safe(o.branch,PATH),path:safe(o.path,PATH),sha:safe(o.existingSha??o.sha,SHA),number:typeof o.number==='number'&&Number.isSafeInteger(o.number)&&o.number>0?o.number:null,...(o.target==='render'||o.target==='firebase'||o.target==='cloudflare'?{target:o.target}:{})};
}
export function createAgentTurnCheckpoints({db,cipherFor,now=Date.now,recoveryKey}:{db:DatabaseSync;cipherFor:(owner:string)=>Cipher;now?:()=>number;recoveryKey?:Buffer}){
 db.exec('CREATE TABLE IF NOT EXISTS agent_turn_checkpoints (owner_id TEXT NOT NULL,id TEXT NOT NULL,conversation_id TEXT NOT NULL,status TEXT NOT NULL,body_enc TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(owner_id,id)); CREATE INDEX IF NOT EXISTS agent_turn_checkpoints_conversation ON agent_turn_checkpoints(owner_id,conversation_id,updated_at);');
 // Separate domain key: does not depend on per-owner keys in the ephemeral DB.
 const capsuleKey=recoveryKey&&recoveryKey.length>=32?Buffer.from(hkdfSync('sha256',recoveryKey,Buffer.alloc(0),'hafize-agent-checkpoint-capsule-v1',32)):null;
 const active=new Map<string,AbortController>();
 // Local admission fence: the outgoing process may keep serving during a
 // Render build. Do not admit new durable tasks after a self-deploy dispatch.
 // Bounded expiry avoids permanently locking a service after a failed build.
 let deployUntil=0;
 const deploymentPending=()=>now()<deployUntil;
 function reserveDeployment(owner:string,id:string){
  if(!active.has(key(owner,id))||active.size!==1||deploymentPending())return false;
  deployUntil=now()+15*60*1000;
  return true;
 }
 // Mirror/other non-agent publication may reserve only when no agent turn is active.
 function reserveIdleDeployment(){
  if(active.size!==0||deploymentPending())return false;
  deployUntil=now()+15*60*1000;
  return true;
 }
 const key=(owner:string,id:string)=>owner+'\0'+id;
 const row=(owner:string,id:string)=>db.prepare('SELECT * FROM agent_turn_checkpoints WHERE owner_id=? AND id=?').get(owner,id) as Row|undefined;
 function read(r:Row):Body{
  const body=JSON.parse(cipherFor(r.owner_id).decrypt(r.body_enc)) as Body;
  return {receipts:Array.isArray(body.receipts)?body.receipts.slice(-MAX_RECEIPTS):[],pending:Array.isArray(body.pending)?body.pending:[],answer:typeof body.answer==='string'?body.answer:'',...(typeof body.taskDigest==='string'&&/^[a-f0-9]{64}$/.test(body.taskDigest)?{taskDigest:body.taskDigest}:{}),...(Array.isArray(body.resumeFiles)?{resumeFiles:body.resumeFiles.filter(r=>r&&PATH.test(r.path)&&SHA.test(r.blobSha)&&SHA.test(r.commitSha)).slice(0,32)}:{}),...(validScopedJob(body.autoJob,body.taskDigest)?{autoJob:body.autoJob}:{}),...(normalizeTaskProgress(body.progress)?{progress:normalizeTaskProgress(body.progress)}:{}),...(validHafizeBroadPlan(body.broadPlan)&&typeof body.taskDigest==='string'&&/^[a-f0-9]{64}$/.test(body.taskDigest)?{broadPlan:body.broadPlan}:{})};
 }
 function update(r:Row,status:State,body:Body){
  db.prepare('UPDATE agent_turn_checkpoints SET status=?,body_enc=?,updated_at=? WHERE owner_id=? AND id=?').run(status,cipherFor(r.owner_id).encrypt(JSON.stringify(body)),now(),r.owner_id,r.id);
 }
 function view(r:Row){
  const body=read(r);
  const status=r.status==='running'&&!active.has(key(r.owner_id,r.id))?'interrupted':r.status;
  return {id:r.id,conversationId:r.conversation_id,status,receipts:body.receipts,pending:body.pending,answer:body.answer,updatedAt:new Date(r.updated_at).toISOString(),startedAt:body.autoJob?.createdAt??r.created_at,...(status==='running'&&body.progress?{progress:body.progress}:{}),...(body.taskDigest?{taskDigest:body.taskDigest}:{}),...(body.resumeFiles?.length?{resumeFiles:body.resumeFiles}:{}) ,...(body.autoJob?{autoJob:body.autoJob}:{}),...(body.broadPlan?{broadPlan:body.broadPlan}:{})};
 }
 function get(owner:string,id:string){
  if(!owner||!isAgentTurnId(id))return null;
  const r=row(owner,id);return r?view(r):null;
 }
 function previous(owner:string,conversation:string){
  if(!owner||!isAgentTurnId(conversation))return null;
  const r=db.prepare('SELECT * FROM agent_turn_checkpoints WHERE owner_id=? AND conversation_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1').get(owner,conversation) as Row|undefined;
  return r?view(r):null;
 }
 /** Authenticated browser backup, not a replay/authorization token. */
 function exportRecovery(owner:string,id:string):string{
  if(!capsuleKey)return '';
  const saved=get(owner,id);if(!saved||saved.pending.length>MAX_PENDING)return ''; // Never issue a partial mutation fence.
  const payload={id:saved.id,conversationId:saved.conversationId,status:saved.status,receipts:saved.receipts.slice(-24).map(r=>({...r,line:r.line.slice(0,900)})),pending:saved.pending,answer:'',updatedAt:saved.updatedAt,issuedAt:now()};
  const raw=Buffer.from(JSON.stringify(payload));
  if(raw.length>45000)return '';
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',capsuleKey,iv);
  cipher.setAAD(Buffer.from(JSON.stringify(['hafize-agent-recovery-v1',owner,saved.conversationId])));
  const data=Buffer.concat([cipher.update(raw),cipher.final()]);
  return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),data.toString('base64url')].join('.');
 }
 function importRecovery(owner:string,conversation:string,value:unknown){
  if(!capsuleKey||!owner||!isAgentTurnId(conversation)||typeof value!=='string'||value.length>64000)return null;
  const parts=value.split('.');if(parts.length!==4||parts[0]!=='v1'||!parts.slice(1).every(p=>/^[A-Za-z0-9_-]+$/.test(p)))return null;
  try{
   const iv=Buffer.from(parts[1]!,'base64url'),tag=Buffer.from(parts[2]!,'base64url');
   if(iv.length!==12||tag.length!==16)return null;
   const decipher=createDecipheriv('aes-256-gcm',capsuleKey,iv);decipher.setAAD(Buffer.from(JSON.stringify(['hafize-agent-recovery-v1',owner,conversation])));decipher.setAuthTag(tag);
   const payload=JSON.parse(Buffer.concat([decipher.update(Buffer.from(parts[3]!,'base64url')),decipher.final()]).toString('utf8'));
   if(!isAgentTurnId(payload.id)||payload.conversationId!==conversation||!['running','answered','incomplete','interrupted','cancelled'].includes(payload.status)||!Number.isSafeInteger(payload.issuedAt)||payload.issuedAt>now()||now()-payload.issuedAt>30*DAY||!Array.isArray(payload.receipts)||!Array.isArray(payload.pending)||payload.receipts.length>24||payload.pending.length>MAX_PENDING)return null;
   return {id:payload.id as string,conversationId:conversation,status:payload.status as State,receipts:payload.receipts as GitHubReceipt[],pending:payload.pending as Pending[],answer:'',updatedAt:String(payload.updatedAt)};
  }catch{return null;}
 }
 // Preview only: a capsule cannot become a running task or refresh its own
 // expiration. Never replace a newer server record with browser history.
 function recoveryPreview(owner:string,conversation:string,id:string,value:unknown){
  if(!owner||!isAgentTurnId(conversation)||!isAgentTurnId(id))return null;
  const live=get(owner,id);
  if(live)return live.conversationId===conversation?{...live,recovered:false}:null;
  const saved=importRecovery(owner,conversation,value);
  if(!saved||saved.id!==id)return null;
  return {...saved,status:'interrupted' as const,snapshotStatus:saved.status,recovered:true};
 }
 function begin(owner:string,conversation:string,id:string,inheritedPending:Pending[]=[],delivery?:{taskDigest:string;resumeFiles:ResumeFile[];autoJob?:ScopedJob;resumeSameTurn?:boolean}){
  if(!owner||!isAgentTurnId(conversation)||!isAgentTurnId(id))return {accepted:false as const,reason:'INVALID_AGENT_TURN'};
  if(!Array.isArray(inheritedPending)||inheritedPending.length>MAX_PENDING)return {accepted:false as const,reason:'AGENT_TURN_PENDING_LIMIT'};
  const existing=row(owner,id);
  const resuming=Boolean(delivery?.resumeSameTurn&&validScopedJob(delivery.autoJob,delivery.taskDigest)&&!inheritedPending.length);
  if(existing&&(!resuming||existing.conversation_id!==conversation||active.has(key(owner,id))||read(existing).pending.length||!['running','interrupted'].includes(existing.status)))return {accepted:false as const,reason:'AGENT_TURN_ALREADY_RECORDED'};
  if(deploymentPending())return {accepted:false as const,reason:'RENDER_DEPLOYMENT_PENDING'};
  if(previous(owner,conversation)?.status==='running')return {accepted:false as const,reason:'AGENT_TURN_ALREADY_RUNNING'};
  // Never silently delete checkpoints, including old uncertain writes. The
  // existing per-owner capacity fence below rejects new work instead.
  const count=db.prepare('SELECT COUNT(*) AS n FROM agent_turn_checkpoints WHERE owner_id=?').get(owner) as {n:number};
  if(!existing&&Number(count.n)>=2000)return {accepted:false as const,reason:'AGENT_TURN_STORAGE_FULL'};
  const body:Body={receipts:[],pending:[...inheritedPending],answer:'',...(delivery&&/^[a-f0-9]{64}$/.test(delivery.taskDigest)?{taskDigest:delivery.taskDigest,resumeFiles:delivery.resumeFiles.slice(0,32),...(validScopedJob(delivery.autoJob,delivery.taskDigest)?{autoJob:delivery.autoJob}:{})}:{})};
  if(existing)update(existing,'running',body);
  else db.prepare('INSERT INTO agent_turn_checkpoints(owner_id,id,conversation_id,status,body_enc,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(owner,id,conversation,'running',cipherFor(owner).encrypt(JSON.stringify(body)),now(),now());
  const controller=new AbortController();
  active.set(key(owner,id),controller);
  return {accepted:true as const,signal:controller.signal};
 }
 function setProgress(owner:string,id:string,value:unknown){
  const r=row(owner,id),progress=normalizeTaskProgress(value);
  if(!r||r.status!=='running'||!active.has(key(owner,id))||!progress)return false;
  const body=read(r);
  if(body.progress&&body.progress.at>progress.at)return false;
  body.progress=progress;update(r,'running',body);return true;
 }
 function setBroadPlan(owner:string,id:string,plan:unknown){
  const r=row(owner,id);
  if(!r||r.status!=='running'||!active.has(key(owner,id))||!validHafizeBroadPlan(plan))return false;
  const body=read(r);
  if(!body.taskDigest||body.pending.length)return false;
  if(body.broadPlan&&JSON.stringify(body.broadPlan)!==JSON.stringify(plan))return false;
  body.broadPlan={repository:plan.repository,branch:plan.branch,paths:[...plan.paths]};
  update(r,'running',body);return true;
 }
 function before(owner:string,id:string,intents:Pending[]){
  const r=row(owner,id);if(!r||r.status!=='running')throw Error('AGENT_TURN_NOT_RUNNING');
  const body=read(r);
  if(!Array.isArray(intents)||body.pending.length+intents.length>MAX_PENDING)throw Error('AGENT_TURN_PENDING_LIMIT');
  body.pending.push(...intents);update(r,'running',body);
 }
 // Record only the approved, normalized result hash before the file PUT.
 // No source, approval ticket, credential or tool arguments in the journal.
 function preparedBranch(owner:string,id:string,target:{repository:string;branch:string}){
  const r=row(owner,id);if(!r||r.status!=='running'||!/^hafize\/auto-[a-z0-9][a-z0-9._-]{0,100}$/.test(target.branch)||target.branch.includes('..')||target.branch.endsWith('.lock'))throw Error('AGENT_TURN_PENDING_TARGET_MISMATCH');
  const body=read(r);
  const matches=body.pending.filter(p=>p.tool==='github_develop'&&p.operation==='branch'&&p.repository.toLowerCase()===target.repository.toLowerCase()&&(!p.branch||p.branch===target.branch));
  if(matches.length!==1)throw Error('AGENT_TURN_PENDING_TARGET_MISMATCH');
  matches[0]!.preparedBranch=target.branch;update(r,'running',body);
 }
 function preparedFile(owner:string,id:string,target:{repository:string;branch:string;path:string;expectedBlob:string}){
  const r=row(owner,id);if(!r||r.status!=='running'||!SHA.test(target.expectedBlob))throw Error('AGENT_TURN_NOT_RUNNING');
  const body=read(r);
  const matches=body.pending.filter(p=>p.tool==='github_develop'&&p.operation==='file'&&p.repository.toLowerCase()===target.repository.toLowerCase()&&p.branch===target.branch&&p.path===target.path);
  if(matches.length!==1)throw Error('AGENT_TURN_PENDING_TARGET_MISMATCH');
  matches[0]!.expectedBlob=target.expectedBlob;
  update(r,'running',body);
 }
 function checkpoint(owner:string,id:string,receipts:GitHubReceipt[],settled:Pending[]){
  const r=row(owner,id);if(!r||r.status!=='running')throw Error('AGENT_TURN_NOT_RUNNING');
  const body=read(r);body.receipts.push(...receipts);body.receipts=body.receipts.slice(-MAX_RECEIPTS);
  for(const intent of settled){const n=body.pending.findIndex(p=>p.tool===intent.tool&&p.repository===intent.repository&&p.operation===intent.operation&&p.branch===intent.branch&&p.path===intent.path&&p.sha===intent.sha&&p.number===intent.number&&p.target===intent.target);if(n>=0)body.pending.splice(n,1);}
  update(r,'running',body);
 }
 function finish(owner:string,id:string,status:Exclude<State,'running'>,answer='',preserveAutoJob=false){
  const r=row(owner,id);
  if(r?.status==='running'){
   const body=read(r);body.answer=answer.slice(0,64000);
   if(!preserveAutoJob||status!=='interrupted'||body.pending.length)delete body.autoJob;
   update(r,body.pending.length&&status==='answered'?'incomplete':status,body);
  }
  active.delete(key(owner,id));
 }
 function cancel(owner:string,id:string){
  if(!get(owner,id))return false;
  const controller=active.get(key(owner,id));if(!controller)return false;
  controller.abort(new Error('AGENT_TURN_CANCELLED'));return true;
 }
 function cancelAll(reason:'AGENT_TURN_SERVER_SHUTDOWN'|'AGENT_TURN_CANCELLED'='AGENT_TURN_SERVER_SHUTDOWN'){let count=0;for(const controller of active.values()){if(!controller.signal.aborted)count++;controller.abort(new Error(reason));}return count;}
 return Object.freeze({begin,get,previous,setProgress,setBroadPlan,before,preparedBranch,preparedFile,checkpoint,finish,cancel,cancelAll,hasActive:()=>active.size>0,activeCount:()=>active.size,reserveDeployment,reserveIdleDeployment,deploymentPending,exportRecovery,importRecovery,recoveryPreview,recoveryAvailable:()=>Boolean(capsuleKey)});
}
export type AgentTurnCheckpoints=ReturnType<typeof createAgentTurnCheckpoints>;
