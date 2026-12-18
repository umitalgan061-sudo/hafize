import {randomInt,randomUUID} from 'node:crypto';
import {createSessionManager} from '../browser-worker/session.mjs';
import {SHARED_FIXTURE} from '../browser-worker/shared-tab.mjs';
import {runAgent,type AgentDeps,type AgentState} from '../public/typed/browser-agent-driver.ts';
import {decideBrowserStep,type StepCompletion} from './browser-agent-step.ts';
import type {HeadlessBrowser,PageSession} from './headless-browser.ts';

// Owner-started end-to-end check: the real language model drives a real
// Chromium tab on the server through the same panel loop, step checks and
// shared-tab session that the live browser uses. The page is the offline test
// form (no network, no account, form-action 'none'), so no website is reached.
// The city and filter are drawn at random for each run, so a pass cannot come
// from a memorised answer. The send is approved by the check itself, because
// the page sends nowhere; the report says that it was asked first.
export const E2E_CITIES=Object.freeze(['Ankara','İzmir','Eskişehir','Konya','Bursa','Antalya']);
export const E2E_FILTERS=Object.freeze(['Otel','Müze']);
export const E2E_KIND='gerçek model + gerçek Chromium (çevrimdışı test sayfası, web yok)';
const MAX_STEPS=8;
export type E2EStep={step:number;kind:string;modelMs:number;roundMs:number;result:string};
export type E2ECheck={id:string;label:string;ok:boolean;note:string};
export type E2EResult={kind:string;model:string;goal:string;ok:boolean;passed:number;total:number;outcome:string;message:string;steps:E2EStep[];checks:E2ECheck[];totalMs:number};

type Holder={page:PageSession|null};
const SCOPE_CHARS='abcdef0123456789';
const freshScope=()=>Array.from({length:64},()=>SCOPE_CHARS[randomInt(16)]).join('');
const code=(e:unknown)=>{const c=String((e as {code?:unknown})?.code||(e as Error)?.message||'');return /^[A-Z0-9_]{2,60}$/.test(c)?c:'BROWSER_E2E_FAILED';};

export function e2eGoal(city:string,filter:string){return `${city} için ${filter.toLocaleLowerCase('tr-TR')} ara`;}

export async function runBrowserE2ECheck({browser,complete,signal,pick=randomInt,now=()=>performance.now()}:{browser:Pick<HeadlessBrowser,'openPage'>;complete:StepCompletion;signal:AbortSignal;pick?:(n:number)=>number;now?:()=>number}):Promise<E2EResult>{
 const city=E2E_CITIES[pick(E2E_CITIES.length)]!,filter=E2E_FILTERS[pick(E2E_FILTERS.length)]!;
 const goal=e2eGoal(city,filter),expected=`Sonuçlar · ${city} · ${filter}`;
 const holder:Holder={page:null};let opens=0;
 const manager=createSessionManager({allowExercise:true,allowKeyboard:false,browser:{openPage:async(options:Parameters<HeadlessBrowser['openPage']>[0])=>{opens++;holder.page=await browser.openPage(options);return holder.page;}}});
 const scope=freshScope();
 const send=(body:Record<string,unknown>)=>manager.execute(scope,body) as Promise<any>;
 const started=now();
 const steps:E2EStep[]=[];let model='',approvals=0,outcome='error',message='';
 try{
  const opened=await send({op:'open',url:SHARED_FIXTURE});
  const id=opened.id;let cur={generation:opened.generation,revision:null as string|null};
  const agent=async(action:Record<string,unknown>)=>{const r=await send({op:'agent',id,generation:cur.generation,revision:action.kind==='observe'?null:cur.revision,actionId:randomUUID(),expires:Date.now()+12000,action});cur=r;return r;};
  const deps:AgentDeps={signal,now,
   observe:()=>agent({kind:'observe'}),
   act:a=>agent(a as unknown as Record<string,unknown>),
   approve:async(asked,ref)=>{approvals++;await send({op:'control',id,kind:'approve',approval:asked.approval!.id});return agent({kind:'submit',ref,approval:asked.approval!.id});},
   decide:async request=>{const r=await decideBrowserStep(request,{complete,signal,now});model||=r.model;return r;},
   state:()=>{},
   log:e=>steps.push({step:e.step,kind:String((e.decision as {kind?:unknown})?.kind??''),modelMs:Math.round(e.modelMs),roundMs:Math.round(e.roundMs),result:String(e.result).slice(0,160)})};
  const state:AgentState={goal,steps:0,history:[]};
  try{const r=await runAgent(state,deps);outcome=r.outcome;message=String(r.message||'').slice(0,300);}
  catch(error){if(signal.aborted)throw error;outcome='error';message=code(error);}
  const page=holder.page;
  const truth=page?await page.evaluate<{heading:string;count:number;city:string;filter:string}>('({heading:document.querySelector("h2")?.textContent||"",count:window.sample?.count??-1,city:document.querySelector("input")?.value||"",filter:document.querySelector("select")?.value||""})').catch(()=>null):null;
  const checks:E2ECheck[]=[
   {id:'outcome',label:'Model görevi bitirdiğini söyledi',ok:outcome==='done',note:outcome==='done'?'Bitti dedi':'Sonuç: '+outcome},
   {id:'fields',label:`Alanlar doğru: ${city} ve ${filter}`,ok:truth?.city===city&&truth?.filter===filter,note:truth?`Sayfada: ${truth.city||'(boş)'} · ${truth.filter}`:'Sayfa okunamadı'},
   {id:'sent-once',label:'Form bir kez gönderildi',ok:truth?.count===1,note:truth?`${truth.count} gönderim`:'Sayfa okunamadı'},
   {id:'verified',label:'Sayfadaki sonuç başlığı beklenenle aynı',ok:truth?.heading===expected,note:truth?.heading||'Başlık yok'},
   {id:'approval',label:'Göndermeden önce onay istendi',ok:approvals===1,note:`${approvals} onay isteği`},
   {id:'budget',label:`En fazla ${MAX_STEPS} adım, tek sekme`,ok:state.steps<=MAX_STEPS&&opens===1,note:`${state.steps} adım, ${opens} sekme`}
  ];
  await send({op:'close',id}).catch(()=>{});
  const passed=checks.filter(c=>c.ok).length;
  return {kind:E2E_KIND,model,goal,ok:passed===checks.length,passed,total:checks.length,outcome,message,steps,checks,totalMs:Math.round(now()-started)};
 }finally{await manager.dispose();}
}
