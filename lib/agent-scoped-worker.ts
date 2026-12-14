import {EventEmitter} from 'node:events';
import {Writable} from 'node:stream';
import {SCOPED_JOB_POLL_MS} from './agent-scoped-job.ts';

/** An internal response sink, not a public route or an auth token. Never
 * stores model output. The normal agent handler owns all mutation guards. */
export function scopedWorkerTransport(principal:{ownerId:string;sessionId:string}){
 const req=Object.assign(new EventEmitter(),{headers:{accept:'application/json'},__hafizePrincipal:Object.freeze({...principal})});
 const sink=new Writable({write(_chunk,_encoding,callback){callback();}});
 let sent=false;
 const headers=new Map<string,unknown>();
 const res=Object.assign(sink,{statusCode:200,setHeader(name:string,value:unknown){headers.set(name.toLowerCase(),value);return this;},getHeader(name:string){return headers.get(name.toLowerCase());},writeHead(status:number,values:Record<string,unknown>={}){this.statusCode=status;for(const [key,value] of Object.entries(values))this.setHeader(key,value);sent=true;return this;}});
 Object.defineProperty(res,'headersSent',{get:()=>sent});
 return {req,res};
}
/** One job per process; Redis CAS is the cross-process fence. Do not launch
 * overlapping polls, and stop admission before the HTTP drain begins. */
export function createScopedWorker<T>({load,run,available,report=()=>{},pollMs=SCOPED_JOB_POLL_MS,now=Date.now}:{load:()=>Promise<readonly T[]>;run:(job:T)=>Promise<void>;available:()=>boolean;report?:(event:'load_failed'|'execution_failed'|'claimed'|'load_recovered',detail?:{code:string;retryInMs:number;failures:number})=>void;pollMs?:number;now?:()=>number}){
 let timer:ReturnType<typeof setInterval>|undefined;
 let stopped=false,busy=false,failures=0,nextPollAt=0,lastCode:string|null=null;
 const safeCode=(error:unknown)=>{const code=(error as {code?:unknown})?.code;return typeof code==='string'&&/^AGENT_JOURNAL_(?:CONFIG_INVALID|UNAVAILABLE|CORRUPT|AUTH|QUOTA|RATE_LIMIT|CONFLICT)$/.test(code)?code:'AGENT_JOURNAL_UNAVAILABLE';};
 async function tick(){
  if(stopped||busy||now()<nextPollAt||!available())return;
  busy=true;
  try{
   let jobs:readonly T[];
   try{jobs=await load();}catch(error){
    failures++;lastCode=safeCode(error);
    const delay=lastCode==='AGENT_JOURNAL_QUOTA'?3600_000:lastCode==='AGENT_JOURNAL_AUTH'||lastCode==='AGENT_JOURNAL_CONFIG_INVALID'?900_000:Math.min(900_000,Math.max(30_000,pollMs)*2**Math.min(failures-1,5));
    nextPollAt=now()+delay;report('load_failed',{code:lastCode,retryInMs:delay,failures});return;
   }
   if(failures)report('load_recovered',{code:lastCode??'AGENT_JOURNAL_UNAVAILABLE',retryInMs:0,failures});
   failures=0;lastCode=null;nextPollAt=now()+(jobs.length?0:Math.max(pollMs,120_000));
   if(stopped||!available()||!jobs.length)return;
   try{report('claimed');await run(jobs[0]!);}catch{report('execution_failed');}
  }finally{busy=false;}
 }
 function start(){if(timer||stopped)return;timer=setInterval(()=>void tick(),pollMs);timer.unref?.();void tick();}
 function stop(){stopped=true;if(timer)clearInterval(timer);timer=undefined;}
 return {start,stop,tick,busy:()=>busy,status:()=>({busy,failures,lastCode,retryInMs:Math.max(0,nextPollAt-now())})};
}
