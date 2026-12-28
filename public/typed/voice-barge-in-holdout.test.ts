// @vitest-environment node
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {createInterimBargeInGate,isPlaybackEcho} from './voice-mode.ts';

type Case = {
  id:string;
  category:string;
  snapshots:string[];
  echoReference:string|null;
  expectedInterrupt:boolean;
};
type Dataset = {schema:string;caseCount:number;cases:Case[]};

const raw=readFileSync(new URL('../../evals/voice/voice-barge-in-holdout-v1.json',import.meta.url),'utf8');
const data=JSON.parse(raw) as Dataset;
const LOCKED_SHA256='4834d1e680372e12320ce10a06009d2f7a1b5149ddf882944b091895e2a33c25';

function evaluate(row:Case):boolean{
  const gate=createInterimBargeInGate();
  let interrupted=false;
  for(const snapshot of row.snapshots){
    if(row.echoReference&&isPlaybackEcho(snapshot,row.echoReference))continue;
    interrupted=gate.observe(snapshot)||interrupted;
  }
  return interrupted;
}

describe('frozen Turkish voice barge-in holdout v1',()=>{
  it('contains at least 200 fixed examples and matches its pinned SHA-256',()=>{
    expect(data.schema).toBe('hafize.voice-interim-holdout.v1');
    expect(data.caseCount).toBe(210);
    expect(data.cases).toHaveLength(210);
    expect(new Set(data.cases.map(row=>row.id)).size).toBe(210);
    expect(createHash('sha256').update(raw,'utf8').digest('hex')).toBe(LOCKED_SHA256);
    expect(data.cases.filter(row=>row.expectedInterrupt)).toHaveLength(110);
    expect(data.cases.filter(row=>!row.expectedInterrupt)).toHaveLength(100);
  });

  it('covers natural speech, context, corrections, echo, ASR instability, noise and agent intents',()=>{
    const categories=new Set(data.cases.map(row=>row.category));
    for(const category of [
      'daily','narrative','followup','correction','long_pause','emotion','interruption',
      'agent_task','current_info','numeric','device','filler','short','unstable',
      'echo','syllable','unrelated','partial','noise','pause','long_unstable'
    ])expect(categories.has(category),category).toBe(true);
    for(const row of data.cases)expect(row.snapshots.length,row.id).toBeGreaterThanOrEqual(2);
  });

  it('matches the frozen expected decision for every transcript sequence',()=>{
    const mismatches=data.cases.filter(row=>evaluate(row)!==row.expectedInterrupt);
    expect(mismatches.map(row=>({id:row.id,expected:row.expectedInterrupt,actual:evaluate(row)}))).toEqual([]);
  });
});
