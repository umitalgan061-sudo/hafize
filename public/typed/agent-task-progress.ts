/** Display-only metadata; never authorizes a replay, write or cancellation.
 * Every stage is supplied by the server, not guessed from model prose. */
export const taskStages=['reading','generating','reviewing','committing','checking'] as const;
export type TaskStage=typeof taskStages[number];
export type TaskProgress={stage:TaskStage;at:number;path?:string;model?:string;attempt?:number;totalFiles?:number;completedFiles?:number};
export type TaskDisplay={progress?:TaskProgress;startedAt?:number;total?:number;completed?:number;queued:boolean;seenAt:number};
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const timestamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<8.64e15;
export function normalizeTaskProgress(v:unknown):TaskProgress|undefined{
 const r=record(v);
 if(!taskStages.includes(r.stage as TaskStage)||!timestamp(r.at))return undefined;
 const path=typeof r.path==='string'&&/^[A-Za-z0-9_.\/-]{1,400}$/.test(r.path)&&!r.path.split('/').some(x=>x==='.'||x==='..')?r.path:undefined;
 const model=typeof r.model==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,259}$/.test(r.model)?r.model:undefined;
 const attempt=typeof r.attempt==='number'&&Number.isInteger(r.attempt)&&r.attempt>=1&&r.attempt<=8?r.attempt:undefined;
 const total=typeof r.totalFiles==='number'&&Number.isInteger(r.totalFiles)&&r.totalFiles>=1&&r.totalFiles<=32?r.totalFiles:undefined;
 const completed=typeof r.completedFiles==='number'&&Number.isInteger(r.completedFiles)&&r.completedFiles>=0&&total!==undefined&&r.completedFiles<=total?r.completedFiles:undefined;
 return {stage:r.stage as TaskStage,at:r.at,...(path?{path}:{}),...(model?{model}:{}),...(attempt?{attempt}:{}),...(total!==undefined&&completed!==undefined?{totalFiles:total,completedFiles:completed}:{})};
}
export function taskDisplay(v:unknown,seenAt:number,previous?:TaskDisplay):TaskDisplay{
 const r=record(v),progress=normalizeTaskProgress(r.progress);
 const queued=typeof r.queued==='boolean'?r.queued:previous?.queued===true;
 const total=typeof r.totalFiles==='number'&&Number.isInteger(r.totalFiles)&&r.totalFiles>0&&r.totalFiles<=32?r.totalFiles:previous?.total;
 const completed=typeof r.completedFiles==='number'&&Number.isInteger(r.completedFiles)&&r.completedFiles>=0&&total!==undefined&&r.completedFiles<=total?r.completedFiles:previous?.completed;
 const chosen=queued?undefined:progress&&(!previous?.progress||progress.at>=previous.progress.at)?progress:previous?.queued?undefined:previous?.progress;
 return {queued,seenAt,startedAt:timestamp(r.startedAt)?r.startedAt:previous?.startedAt,...(total!==undefined?{total}:{}),...(completed!==undefined?{completed}:{}),...(chosen?{progress:chosen}:{})};
}
const labels:Record<TaskStage,string>={reading:'Kaynak dosya okunuyor',generating:'Kod üretiliyor',reviewing:'Kod denetleniyor',committing:'Commit doğrulanıyor',checking:'Teslimat kontrol ediliyor'};
export const TASK_POLL_INTERVAL=15_000;
export const TASK_STALE_AFTER=75_000;
export function taskStatusStale(view:TaskDisplay|undefined,online:boolean,now:number){return !online||!view||now-view.seenAt>TASK_STALE_AFTER;}
export function taskPollDue(view:TaskDisplay|undefined,lastPollAt:number,now:number,force=false){return now-lastPollAt>=(force?3000:TASK_POLL_INTERVAL)&&(force||!view||now-view.seenAt>=TASK_POLL_INTERVAL);}
export function taskDisplayLabel(view:TaskDisplay|undefined,confirmed:boolean,online:boolean,now:number){
 if(!confirmed)return 'Sunucu onayı bekleniyor';
 if(taskStatusStale(view,online,now)||!view){
  const last=view?.queued?'kalıcı kuyrukta':view?.progress?labels[view.progress.stage]:null;
  return (online?'Son durum güncellenemedi':'Çevrimdışı · son durum güncellenemedi')+
   (last?' · Son doğrulama: '+last:' · görev kaydı korunuyor');
 }
 if(view.queued)return 'Kalıcı kuyrukta · yürütücü bekleniyor';
 if(view.progress&&now-view.progress.at>180_000)return 'Sunucuda kayıtlı · yeni işlem kanıtı bekleniyor';
 return view.progress?labels[view.progress.stage]:'Sunucu kaydı doğrulandı · işlem kanıtı bekleniyor';
}
