import {isNvidiaLabDeferred} from './nvidia-request-governor.ts';
import {INKLING_MODELS} from './model-lab-provider-profile.ts';
import type {createModelLab} from './model-lab.ts';
/** A single bounded cycle uses the existing shared lab budget, not user content.
 * On a warm service this is called by the existing periodic maintenance tick. */
export function createInklingLabRefresh(lab:ReturnType<typeof createModelLab>|null,now=Date.now,log=console.info){
 const last=new Map<string,number>();let active:Promise<void>|null=null;let stopped=false;let abort:AbortController|null=null;
 async function execute(){
  if(!lab||stopped)return;
  const s=lab.status();if(s.running||s.blockedUntil||s.requestsRemaining<4)return;
  const preferred=[...INKLING_MODELS,...s.eligible.filter(id=>!INKLING_MODELS.includes(id))];
  const model=preferred.filter(id=>s.eligible.includes(id)&&(!last.has(id)||now()-last.get(id)!>=6*60*60_000)&&(!s.verifiedAgentModels.includes(id)||s.deepPendingModels.includes(id))).sort((a,b)=>Number(last.has(a))-Number(last.has(b))||(last.get(a)??0)-(last.get(b)??0))[0];
  if(!model)return;last.set(model,now());abort=new AbortController();
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(180_000)]);
  try{
   const smoke=await lab.probe(model,signal);
   if(smoke.status==='passed'&&smoke.chat&&smoke.tools&&!lab.status().blockedUntil&&lab.status().requestsRemaining>=2){
    const deep=await lab.deepProbe(model,signal);
    log(JSON.stringify({event:'hafize.inkling_lab',model,status:deep.status,language:deep.language,reasoning:deep.reasoning,coding:deep.coding,streamToolFollowup:deep.toolFollowup,eligibleForAgent:lab.status().verifiedAgentModels.includes(model)}));
   }else log(JSON.stringify({event:'hafize.inkling_lab',model,status:smoke.status,tools:smoke.toolProbeStatus,turkish:smoke.turkish,reasoning:smoke.reasoning,coding:smoke.coding}));
  }catch(error){if(isNvidiaLabDeferred(error)){last.delete(model);log(JSON.stringify({event:'hafize.inkling_lab',model,status:'deferred_foreground'}));}else log(JSON.stringify({event:'hafize.inkling_lab',model,status:'interrupted'}));}
  finally{abort=null;}
 }
 return {tick:()=>{if(!active&&!stopped)active=execute().finally(()=>{active=null;});return active??Promise.resolve();},stop:async()=>{stopped=true;abort?.abort();await active;},resume:()=>{stopped=false;}};
}
