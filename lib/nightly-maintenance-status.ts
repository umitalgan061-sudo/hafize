const ROOT='https://api.github.com/repos/umitalgan061-sudo/hafize/actions/workflows/';
const SHA=/^[0-9a-f]{40}$/i;
const states=new Set(['queued','in_progress','completed','requested','waiting','pending']);
const conclusions=new Set(['success','failure','cancelled','skipped','timed_out','action_required','neutral','stale','startup_failure']);
export function maintenanceRun(value:unknown){
 if(!value||typeof value!=='object')return null;
 const r=value as Record<string,unknown>;
 if(!Number.isSafeInteger(r.id)||Number(r.id)<1||typeof r.head_sha!=='string'||!SHA.test(r.head_sha)||r.head_branch!=='main'||typeof r.status!=='string'||!states.has(r.status))return null;
 return {id:Number(r.id),sha:r.head_sha,status:r.status,conclusion:typeof r.conclusion==='string'&&conclusions.has(r.conclusion)?r.conclusion:null,
 startedAt:typeof r.created_at==='string'&&Number.isFinite(Date.parse(r.created_at))?r.created_at:null,
 updatedAt:typeof r.updated_at==='string'&&Number.isFinite(Date.parse(r.updated_at))?r.updated_at:null,
 url:'https://github.com/umitalgan061-sudo/hafize/actions/runs/'+Number(r.id)};
}
export function nextMaintenanceAt(now=Date.now()){
 const day=new Date(now);day.setUTCHours(1,0,0,0);
 if(day.getTime()<=now)day.setUTCDate(day.getUTCDate()+1);
 return day.toISOString();
}
export function createNightlyMaintenanceStatus(send:typeof fetch=fetch,now=Date.now){
 let cached:{expires:number;value:Awaited<ReturnType<typeof load>>}|null=null;
 let pending:Promise<Awaited<ReturnType<typeof load>>>|null=null;
 async function read(workflow:string,event:string){
  try{
   const url=ROOT+workflow+'/runs?branch=main&event='+event+'&per_page=5';
   const response=await send(url,{headers:{Accept:'application/vnd.github+json','User-Agent':'hafize-maintenance-status'},signal:AbortSignal.timeout(6500),redirect:'error',cache:'no-store'});
   if(!response.ok){await response.body?.cancel();return {available:false,run:null};}
   const data=await response.json();
   if(!Array.isArray(data?.workflow_runs))return {available:false,run:null};
   const run=data.workflow_runs.filter((r:Record<string,unknown>)=>r?.event===event).map(maintenanceRun).find(Boolean)??null;
   return {available:true,run};
  }catch{return {available:false,run:null};}
 }
 async function load(){
  const [audit,release]=await Promise.all([read('quality.yml','schedule'),read('hafize-render-release.yml','workflow_run')]);
  return {observedAt:new Date(now()).toISOString(),audit,release,repairMode:'external_scheduled_agent',nativeRepair:false};
 }
 return async function status(){
  if(!cached||cached.expires<=now()){
   if(!pending)pending=load().then(value=>{cached={expires:now()+120000,value};return value;}).finally(()=>{pending=null;});
   await pending;
  }
  return {...cached!.value,nextRunAt:nextMaintenanceAt(now())};
 };
}
