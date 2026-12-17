import {describe,expect,it} from 'vitest';
import {createVoiceTiming,voiceStageSummary} from './voice-stage-timing.ts';
describe('voice turn stage timings',()=>{
 it('measures real callback, not queued speech, and does not invent missing ASR events',()=>{
  let t=100;const meter=createVoiceTiming(()=>t);
  const id=meter.begin({speechEnd:60,finalAsr:90});
  t=200;meter.mark(id,'replyVisible');t=220;meter.mark(id,'phrase');t=240;meter.mark(id,'ttsRequested','piper');
  expect(meter.summary()).toEqual([]);
  t=540;meter.mark(id,'playback','piper');
  expect(meter.summary()[0]).toMatchObject({engine:'piper',turns:1,metrics:{submitted:{count:1,p50:440},response:{p50:480},synthesis:{p50:300},recognition:null}});
  t=800;meter.mark(id,'playback','piper');expect(meter.summary()[0]?.metrics.submitted?.p50).toBe(440);
 });
 it('ignores cancelled generations, does not mix engines, and resets session data',()=>{
  let t=0;const meter=createVoiceTiming(()=>t);const old=meter.begin();
  t=10;const newer=meter.begin();t=100;meter.mark(old,'playback','nim');expect(meter.summary()).toEqual([]);
  t=110;meter.mark(newer,'ttsRequested','browser');t=200;meter.mark(newer,'playback','browser');
  t=250;meter.mark(newer,'stopRequested');t=255;meter.mark(newer,'stopReturned','browser');
  expect(meter.summary()[0]?.metrics.interruption?.p95).toBe(5);
  meter.invalidate();meter.mark(newer,'playback','nim');expect(meter.summary()).toHaveLength(1);
  meter.reset();expect(meter.summary()).toEqual([]);
 });
 it('uses nearest rank percentiles and retains at most 100 turns',()=>{
  expect(voiceStageSummary([1,2,100,3])).toEqual({count:4,p50:2,p95:100,worst:100});
  let t=0;const meter=createVoiceTiming(()=>t);
  for(let i=0;i<120;i++){const id=meter.begin();t+=1;meter.mark(id,'playback','nim');}
  expect(meter.summary()[0]?.turns).toBe(100);
 });
});
