export const DAY=86400000;
export const SAMPLE_LIMIT=1000;
export function analyticsWindow(now:number){
  const today=Math.floor(now/DAY)*DAY;
  return Array.from({length:14},(_,i)=>({start:today-(13-i)*DAY,end:today-(12-i)*DAY-1}));
}
export type AuditSample={status:number;ms:number;event:string};
export function summarizeSample(rows:AuditSample[]){
  const types:Record<string,number>={};
  let success=0,clientErrors=0,serverErrors=0;
  const durations:number[]=[];
  for(const row of rows){
    if(row.status>=200&&row.status<400)success++;
    else if(row.status>=400&&row.status<500)clientErrors++;
    else if(row.status>=500&&row.status<600)serverErrors++;
    const key=['login','logout','chat','agent','workspace','api','location.update','admin.suspend','admin.restore','admin.revoke','admin.labels','admin.quota','admin.delete'].includes(row.event)?row.event:'other';
    types[key]=(types[key]||0)+1;
    if(Number.isFinite(row.ms)&&row.ms>0)durations.push(row.ms);
  }
  durations.sort((a,b)=>a-b);
  return {sampleSize:rows.length,success,clientErrors,serverErrors,types,
    measured:durations.length,medianMs:durations.length?durations[Math.ceil(durations.length*.5)-1]:null,
    p95Ms:durations.length?durations[Math.ceil(durations.length*.95)-1]:null};
}
export function eventFilter(params:URLSearchParams){
  const status=params.get('status')||'';
  const category=['2xx','3xx','4xx','5xx'].includes(status)?Number(status[0]):0;
  const event=params.get('event')||'';
  const type=['login','logout','chat','agent','workspace','api','location.update','admin.suspend','admin.restore','admin.revoke','admin.labels','admin.quota','admin.delete'].includes(event)?event:'';
  const requested=Number(params.get('days'));
  const days=[1,7,30].includes(requested)?requested:30;
  return {category,type,days};
}
