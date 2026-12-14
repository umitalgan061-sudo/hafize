import { describe, expect, it } from 'vitest';
import { createScheduleWorker } from './schedule-worker.ts';

function store(){
  const calls:{kind:string;id:string}[]=[];
  let claimed=false;
  return {
    calls,
    claimDue:async()=>{if(claimed)return [];claimed=true;return [{scheduleId:'s1',traceId:'t1',agentId:'a1',task:'x',attempts:1,maxAttempts:2}];},
    complete:async(id:string)=>{calls.push({kind:'complete',id});},
    fail:async(id:string)=>{calls.push({kind:'fail',id});}
  };
}

describe('schedule worker',()=>{
  it('completes successful jobs',async()=>{
    const value=store();
    const worker=createScheduleWorker({store:value,registry:{agents:[{id:'a1'}]},executeAgentTask:async()=>({ok:true})});
    const result=await worker.runDue();
    expect(result.claimed).toBe(1);
    expect(value.calls).toEqual([{kind:'complete',id:'s1'}]);
  });
  it('retries failed jobs before the final attempt',async()=>{
    const value=store();
    const worker=createScheduleWorker({store:value,registry:{agents:[{id:'a1'}]},executeAgentTask:async()=>({ok:false,error:'X'})});
    const result=await worker.runDue();
    expect(result.results[0]).toMatchObject({ok:false,retryScheduled:true});
    expect(value.calls[0]?.kind).toBe('fail');
  });
  it('does not preclaim other tasks when a terminal write fails',async()=>{
    const pending=['s1','s2','s3'],seen:string[]=[];
    const worker=createScheduleWorker({
      store:{
        claimDue:async({limit})=>pending.splice(0,limit).map(scheduleId=>({scheduleId,traceId:scheduleId,agentId:'a1',task:'x',attempts:1,maxAttempts:2})),
        complete:async()=>{throw Error('STORE_UNAVAILABLE');},
        fail:async()=>{}
      },
      registry:{agents:[{id:'a1'}]},
      executeAgentTask:async(input)=>{seen.push((input as {scheduleId:string}).scheduleId);return{ok:true};}
    });
    await expect(worker.runDue()).rejects.toThrow('STORE_UNAVAILABLE');
    expect(seen).toEqual(['s1']);
    expect(pending).toEqual(['s2','s3']);
  });
  it('retries only the terminal write after a temporary persistence outage',async()=>{
    const pending=['s1','s2'],seen:string[]=[],completed:string[]=[];
    let available=false;
    const worker=createScheduleWorker({
      store:{
        claimDue:async({limit})=>pending.splice(0,limit).map(scheduleId=>({scheduleId,traceId:scheduleId,agentId:'a1',task:'x',attempts:1,maxAttempts:2})),
        complete:async(id)=>{if(!available)throw Error('STORE_UNAVAILABLE');completed.push(id);},
        fail:async()=>{}
      },
      registry:{agents:[{id:'a1'}]},
      executeAgentTask:async(input)=>{seen.push((input as {scheduleId:string}).scheduleId);return{ok:true};}
    });
    await expect(worker.runDue()).rejects.toThrow('STORE_UNAVAILABLE');
    await expect(worker.runDue()).rejects.toThrow('STORE_UNAVAILABLE');
    expect(seen).toEqual(['s1']);
    expect(pending).toEqual(['s2']);
    available=true;
    await worker.runDue();
    expect(seen).toEqual(['s1','s2']);
    expect(completed).toEqual(['s1','s2']);
  });
  it('coalesces concurrent ticks into one drain',async()=>{
    const value=store();
    let finish!:()=>void;
    let executions=0;
    const gate=new Promise<void>(resolve=>{finish=resolve;});
    const worker=createScheduleWorker({store:value,registry:{agents:[{id:'a1'}]},executeAgentTask:async()=>{executions++;await gate;return{ok:true};}});
    const first=worker.runDue();
    const second=worker.runDue();
    expect(first).toBe(second);
    finish();
    expect(await first).toEqual(await second);
    expect(executions).toBe(1);
    expect(value.calls).toEqual([{kind:'complete',id:'s1'}]);
  });
  it('recomputes a retry time after a prolonged persistence outage',async()=>{
    let clock=100000,available=false,claimed=false;
    const times:string[]=[];
    let executions=0;
    const worker=createScheduleWorker({
      store:{
        claimDue:async()=>{if(claimed)return [];claimed=true;return [{scheduleId:'s1',traceId:'t1',agentId:'a1',task:'x',attempts:1,maxAttempts:2}];},
        complete:async()=>{},
        fail:async(_id,input)=>{if(!available)throw Error('STORE_UNAVAILABLE');times.push(input.retryAt!);}
      },
      registry:{agents:[{id:'a1'}]},now:()=>new Date(clock),retryDelayMs:1000,
      executeAgentTask:async()=>{executions++;return{ok:false,error:'TEMPORARY_FAILURE'};}
    });
    await expect(worker.runDue()).rejects.toThrow('STORE_UNAVAILABLE');
    clock+=10000;available=true;
    await worker.runDue();
    expect(times).toEqual([new Date(clock+1000).toISOString()]);
    expect(executions).toBe(1);
  });
});

it('defers result-storage failures without consuming a model execution attempt',async()=>{const value=store();const deferred:string[]=[];const worker=createScheduleWorker({store:{...value,defer:async(id)=>{deferred.push(id);}},registry:{agents:[{id:'a1'}]},executeAgentTask:async()=>({ok:false,error:'SCHEDULE_RESULT_STORAGE_UNAVAILABLE'})});expect((await worker.runDue()).results[0]).toMatchObject({attemptRefunded:true,retryScheduled:true});expect(deferred).toEqual(['s1']);expect(value.calls).toEqual([]);});
