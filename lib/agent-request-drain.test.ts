import {describe,it,expect,vi} from 'vitest';
import {createAgentRequestDrain} from './agent-request-drain.ts';
describe('agent request drain',()=>{
 it('rejects new work after shutdown, and waits for terminal persistence',async()=>{
  const drain=createAgentRequestDrain();
  let saved=false;
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const task=drain.start(async()=>{await pending;saved=true;});
  expect(drain.activeCount()).toBe(1);
  const completed=drain.drain();
  expect(drain.closing()).toBe(true);
  expect(drain.start(async()=>{throw Error('not admitted');})).toBeNull();
  expect(saved).toBe(false);
  release();await task;
  expect(await completed).toBe(true);
  expect(saved).toBe(true);
  expect(drain.activeCount()).toBe(0);
 });
 it('settles rejected handlers and does not make shutdown fail',async()=>{
  const drain=createAgentRequestDrain();
  const task=drain.start(async()=>{throw Error('failed');})!;
  const result=drain.drain();
  await expect(task).rejects.toThrow('failed');
  expect(await result).toBe(true);
  expect(drain.activeCount()).toBe(0);
 });
 it('bounds the shutdown wait without losing track of unfinished work',async()=>{
  vi.useFakeTimers();
  try{
   const drain=createAgentRequestDrain();
   let release!:()=>void;
   const task=drain.start(()=>new Promise<void>(resolve=>{release=resolve;}));
   const result=drain.drain(50);
   await vi.advanceTimersByTimeAsync(50);
   expect(await result).toBe(false);
   expect(drain.activeCount()).toBe(1);
   release();await task;
   expect(await drain.drain()).toBe(true);
   expect(drain.activeCount()).toBe(0);
  }finally{vi.useRealTimers();}
 });
});

it('lets a nearly finished task persist without cancellation, and cancels only after grace expires',async()=>{
 vi.useFakeTimers();
 try{
  const early=createAgentRequestDrain();const cancel=vi.fn();
  let release!:()=>void;
  const task=early.start(()=>new Promise<void>(r=>{release=r;}))!;
  const finished=early.settle(cancel,80,120);
  await vi.advanceTimersByTimeAsync(10);release();await task;
  expect(await finished).toEqual({drained:true,cancelled:false});
  expect(cancel).not.toHaveBeenCalled();
  const late=createAgentRequestDrain();let finish!:()=>void;
  const second=late.start(()=>new Promise<void>(r=>{finish=r;}))!;
  const stop=vi.fn(()=>finish());
  const result=late.settle(stop,80,120);
  await vi.advanceTimersByTimeAsync(79);expect(stop).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);await second;
  expect(await result).toEqual({drained:true,cancelled:true});
  expect(stop).toHaveBeenCalledTimes(1);
  expect(late.start(async()=>{})).toBeNull();
 }finally{vi.useRealTimers();}
});
it('bounds graceful wait plus final flush even if a handler does not settle',async()=>{
 vi.useFakeTimers();
 try{
  const drain=createAgentRequestDrain();let release!:()=>void;
  const task=drain.start(()=>new Promise<void>(r=>{release=r;}))!;
  const cancel=vi.fn();
  const result=drain.settle(cancel,80,120);
  await vi.advanceTimersByTimeAsync(200);
  expect(await result).toEqual({drained:false,cancelled:true});
  expect(cancel).toHaveBeenCalledTimes(1);
  release();await task;
 }finally{vi.useRealTimers();}
});

describe('agent request drain release fence',()=>{
 it('blocks a release while any other agent handler is admitted or still saving',async()=>{
  const drain=createAgentRequestDrain();
  expect(drain.canReserveDeployment()).toBe(true);
  expect(drain.canReserveDeployment(1)).toBe(false);
  let first!:()=>void,second!:()=>void;
  const a=drain.start(()=>new Promise<void>(resolve=>{first=resolve;}))!;
  expect(drain.canReserveDeployment()).toBe(false);
  expect(drain.canReserveDeployment(1)).toBe(true);
  const b=drain.start(()=>new Promise<void>(resolve=>{second=resolve;}))!;
  expect(drain.canReserveDeployment()).toBe(false);
  expect(drain.canReserveDeployment(1)).toBe(false);
  await Promise.resolve();
  second();await b;await Promise.resolve();
  expect(drain.canReserveDeployment(1)).toBe(true);
  first();await a;await Promise.resolve();
  expect(drain.canReserveDeployment()).toBe(true);
  drain.stop();
  expect(drain.canReserveDeployment()).toBe(false);
  expect(drain.canReserveDeployment(1)).toBe(false);
 });
});
