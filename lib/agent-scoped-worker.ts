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
export function createScopedWorker<T>({load,run,available,report=()=>{},pollMs=SCOPED_JOB_POLL_MS}:{load:()=>Promise<readonly T[]>;run:(job:T)=>Promise<void>;available:()=>boolean;report?:(event:'load_failed'|'execution_failed'|'claimed')=>void;pollMs?:number}){
 let timer:ReturnType<typeof setInterval>|undefined;
 let stopped=false,busy=false;
 async function tick(){
  if(stopped||busy||!available())return;
  busy=true;
  try{
   let jobs:readonly T[];
   try{jobs=await load();}catch{report('load_failed');return;}
   if(stopped||!available()||!jobs.length)return;
   try{report('claimed');await run(jobs[0]!);}catch{report('execution_failed');}
  }finally{busy=false;}
 }
 function start(){if(timer||stopped)return;timer=setInterval(()=>void tick(),pollMs);timer.unref?.();void tick();}
 function stop(){stopped=true;if(timer)clearInterval(timer);timer=undefined;}
 return {start,stop,tick,busy:()=>busy};
}
