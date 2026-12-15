import {afterEach,describe,expect,it} from 'vitest';
import {markListening,processVitals,resetProcessVitals} from './process-vitals.ts';
afterEach(resetProcessVitals);
describe('process vitals',()=>{
  it('rounds memory to whole megabytes and keeps the first listen time',()=>{
    expect(processVitals({rss:190*1_048_576+300_000,heapUsed:80*1_048_576})).toEqual({startupMs:null,memoryMb:190,heapMb:80});
    markListening(3.4567);markListening(99);
    expect(processVitals({rss:0,heapUsed:0}).startupMs).toBe(3457);
  });
  it('ignores impossible readings',()=>{
    markListening(Number.NaN);
    expect(processVitals({rss:-1,heapUsed:Number.NaN})).toEqual({startupMs:null,memoryMb:null,heapMb:null});
  });
});
