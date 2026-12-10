const REPO='umitalgan061-sudo/hafize';
const ROOT='https://api.github.com/repos/'+REPO;
const SHA=/^[0-9a-f]{40}$/i;
const states=new Set(['queued','in_progress','completed','requested','waiting','pending']);
const conclusions=new Set(['success','failure','cancelled','skipped','timed_out','action_required','neutral','stale','startup_failure']);
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const date=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:null;
const id=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0?value:null;
export function maintenanceRun(value:unknown){
 const r=record(value);
 if(!id(r.id)||typeof r.head_sha!=='string'||!SHA.test(r.head_sha)||r.head_branch!=='main'||typeof r.status!=='string'||!states.has(r.status))return null;
 return {id:Number(r.id),sha:r.head_sha,status:r.status,conclusion:typeof r.conclusion==='string'&&conclusions.has(r.conclusion)?r.conclusion:null,
 startedAt:date(r.created_at),updatedAt:date(r.updated_at),url:'https://github.com/'+REPO+'/actions/runs/'+Number(r.id)};
}
type Run=NonNullable<ReturnType<typeof maintenanceRun>>;
type Result={available:boolean;run:Run|null};
export function maintenanceJobResults(run:Run,raw:unknown):{audit:Result;release:Result;postAudit:Result}{
 const unavailable={available:false,run:null};
 if(!Array.isArray(raw))return {audit:unavailable,release:unavailable,postAudit:unavailable};
 const rows=raw.map(record);
 const job=(name:string)=>rows.find(r=>r.name===name||r.name==='nightly-release / '+name);
 const quality=['Node 24.21.0','Node 26.10.0','Full regression suite','Windows local Chromium startup'].map(job);
 const state=(jobs:(Record<string,unknown>|undefined)[],complete=false):Result=>{
  if(jobs.some(j=>!j))return {available:true,run:run.status==='completed'?null:{...run,status:'queued',conclusion:null}};
  const present=jobs as Record<string,unknown>[];
  if(present.some(j=>typeof j.status!=='string'||!states.has(j.status)))return unavailable;
  const done=present.every(j=>j.status==='completed');
  const values=present.map(j=>j.conclusion);
  const conclusion=done?(values.every(c=>c==='success')?'success':values.some(c=>c==='failure')?'failure':values.every(c=>c==='skipped')?'skipped':values.some(c=>c==='timed_out')?'timed_out':values.some(c=>c==='cancelled')?'cancelled':null):null;
  const dates=present.map(j=>date(j.started_at)).filter((x):x is string=>x!==null).sort();
  return {available:true,run:{...run,status:done?'completed':present.some(j=>j.status==='in_progress')?'in_progress':'queued',conclusion,startedAt:dates[0]??run.startedAt}};
 };
 return {audit:state(quality),release:state([job('release')]),postAudit:state([job('post-release-audit')])};
}
export function nextMaintenanceAt(now=Date.now()){
 const day=new Date(now);day.setUTCHours(1,0,0,0);
 if(day.getTime()<=now)day.setUTCDate(day.getUTCDate()+1);
 return day.toISOString();
}
export function maintenancePull(value:unknown){
 const r=record(value),head=record(r.head),base=record(r.base),headRepo=record(head.repo);
 if(!id(r.number)||headRepo.full_name!==REPO||base.ref!=='main'||typeof head.ref!=='string'||!/^hafize\/nightly-[A-Za-z0-9-]{1,100}$/.test(head.ref)||typeof head.sha!=='string'||!SHA.test(head.sha)||!['open','closed'].includes(String(r.state)))return null;
 const merged=typeof r.merged_at==='string'&&date(r.merged_at)!==null&&typeof r.merge_commit_sha==='string'&&SHA.test(r.merge_commit_sha);
 return {number:Number(r.number),branch:head.ref,sha:head.sha,merged,state:merged?'merged':String(r.state),updatedAt:date(r.updated_at),url:'https://github.com/'+REPO+'/pull/'+Number(r.number)};
}
export function createNightlyMaintenanceStatus(send:typeof fetch=fetch,now=Date.now){
 let cached:{expires:number;value:Awaited<ReturnType<typeof load>>}|null=null;
 let pending:Promise<Awaited<ReturnType<typeof load>>>|null=null;
 type Snapshot=Awaited<ReturnType<typeof load>>;
 type Evidence<T>={observedAt:string;value:T};
 let lastVerified:{audit?:Evidence<Snapshot['audit']>;release?:Evidence<Snapshot['release']>;postAudit?:Evidence<Snapshot['postAudit']>;repair?:Evidence<Snapshot['repair']>}={};
 async function read(path:string){
  try{
   const response=await send(ROOT+path,{headers:{Accept:'application/vnd.github+json','User-Agent':'hafize-maintenance-status'},signal:AbortSignal.timeout(4500),redirect:'error',cache:'no-store'});
   if(!response.ok){await response.body?.cancel();return null;}
   return await response.json();
  }catch{return null;}
 }
 async function load(){
  const [data,pulls]=await Promise.all([read('/actions/workflows/quality.yml/runs?branch=main&event=schedule&per_page=5'),read('/pulls?state=all&sort=updated&direction=desc&per_page=50')]);
  const run=Array.isArray(data?.workflow_runs)?data.workflow_runs.filter((r:Record<string,unknown>)=>r?.event==='schedule').map(maintenanceRun).find(Boolean)??null:null;
  const fallback={available:Array.isArray(data?.workflow_runs),run:null};
  const jobs=run?await read('/actions/runs/'+run.id+'/jobs?per_page=100&filter=latest'):null;
  const phases=run?maintenanceJobResults(run,jobs?.jobs):{audit:fallback,release:fallback,postAudit:fallback};
  return {observedAt:new Date(now()).toISOString(),...phases,repair:{available:Array.isArray(pulls),pull:Array.isArray(pulls)?pulls.map(maintenancePull).find(Boolean)??null:null},repairMode:'external_scheduled_agent',nativeRepair:false};
 }
 return async function status(){
  if(!cached||cached.expires<=now()){
   if(!pending)pending=load().then(value=>{
    const observedAt=value.observedAt;
    lastVerified={
     audit:value.audit.available?{observedAt,value:value.audit}:lastVerified.audit,
     release:value.release.available?{observedAt,value:value.release}:lastVerified.release,
     postAudit:value.postAudit.available?{observedAt,value:value.postAudit}:lastVerified.postAudit,
     repair:value.repair.available?{observedAt,value:value.repair}:lastVerified.repair
    };
    const complete=value.audit.available&&value.release.available&&value.postAudit.available&&value.repair.available;
    cached={expires:now()+(complete?300000:15000),value};return value;
   }).finally(()=>{pending=null;});
   await pending;
  }
  return {...cached!.value,lastVerified:{...lastVerified},nextRunAt:nextMaintenanceAt(now())};
 };
}
