import {describe,expect,it} from 'vitest';
import {runLifecycle,TASK_STATES} from './task-lifecycle.ts';

const run=(status:string,abortReason?:string,steps:Record<string,{status:string;attempts:number;error?:string}>={})=>({status,steps,...(abortReason?{abortReason}:{})});

describe('task lifecycle',()=>{
 it('names every stored run status in the shared vocabulary',()=>{
  expect(runLifecycle(run('succeeded'),false)).toEqual({state:'completed',reason:null,terminal:true});
  expect(runLifecycle(run('failed'),false)).toMatchObject({state:'failed',terminal:true});
  expect(runLifecycle(run('awaiting_approval'),false)).toEqual({state:'waiting_for_user',reason:'approval',terminal:false});
  expect(runLifecycle(run('aborted','paused'),false)).toEqual({state:'paused',reason:'paused',terminal:false});
  expect(runLifecycle(run('aborted','cancelled'),false)).toMatchObject({state:'cancelled',terminal:true});
  expect(runLifecycle(run('aborted','budget:maxWallTime'),false)).toEqual({state:'failed',reason:'budget:maxWallTime',terminal:true});
  expect(runLifecycle(run('aborted','critic: hedef ulaşılamaz'),false)).toMatchObject({state:'failed'});
  expect(runLifecycle(run('weird'),false)).toMatchObject({state:'failed',reason:'unknown_status'});
  for(const s of ['completed','failed','cancelled','paused','waiting_for_user'])expect(TASK_STATES).toContain(s);
 });
 it('never reports a stopped process as running',()=>{
  expect(runLifecycle(run('running'),false)).toEqual({state:'paused',reason:'interrupted',terminal:false});
  expect(runLifecycle(run('aborted','detached_execution_interrupted'),false)).toMatchObject({state:'paused',reason:'interrupted'});
  expect(runLifecycle(run('running'),true)).toMatchObject({state:'running'});
 });
 it('shows a retry only while a failed step is being tried again',()=>{
  expect(runLifecycle(run('running',undefined,{s1:{status:'running',attempts:2,error:'TIMEOUT'}}),true)).toMatchObject({state:'retrying'});
  expect(runLifecycle(run('running',undefined,{s1:{status:'running',attempts:1}}),true)).toMatchObject({state:'running'});
  expect(runLifecycle(run('running',undefined,{s1:{status:'failed',attempts:3,error:'TIMEOUT'}}),true)).toMatchObject({state:'running'});
 });
 it('asks the person when an external action may or may not have happened',()=>{
  expect(runLifecycle(run('aborted','mutation_reconciliation_required'),false)).toEqual({state:'waiting_for_user',reason:'reconcile',terminal:false});
 });
});
