import {describe,expect,it} from 'vitest';
import {createVoiceTiming,voiceStageSummary} from './voice-stage-timing.ts';
describe('voice turn stage timings',()=>{
 it('measures real callback, not queued speech, and does not invent missing ASR events',()=>{
  let t=100;const meter=createVoiceTiming(()=>t);
  const id=meter.begin({speechEnd:60,firstAsr:80,finalAsr:90});
  t=200;meter.mark(id,'replyVisible');t=220;meter.mark(id,'phrase');t=240;meter.mark(id,'ttsRequested','piper');
  expect(meter.summary()).toEqual([]);
  t=300;meter.mark(id,'ttsReady','piper');
  expect(meter.summary()).toEqual([]);
  t=540;meter.mark(id,'playback','piper');
  expect(meter.summary()[0]).toMatchObject({engine:'piper',turns:1,metrics:{
   submitted:{count:1,p50:440},response:{p50:480},synthesis:{p50:300},recognition:null,
   asrFinalization:{count:1,p50:10},finalToSend:{count:1,p50:10},reply:{count:1,p50:100},firstAudio:{count:1,p50:340},
   ttsPreparation:{count:1,p50:60},readyToPlayback:{count:1,p50:240}
  }});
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

it('retains failed and interrupted attempts without pretending playback occurred',()=>{
 let t=0;const meter=createVoiceTiming(()=>++t);
 const a=meter.begin();meter.fail(a,'submitTimeout');
 const b=meter.begin();meter.mark(b,'ttsRequested','piper');meter.fail(b,'ttsTimeout');
 const c=meter.begin();meter.mark(c,'playback','browser');meter.fail(c,'ttsError');
 const d=meter.begin();meter.mark(d,'stopRequested');meter.mark(d,'stopReturned','nim');
 const f=meter.begin();meter.fail(a,'ttsError');
 expect(meter.outcomes()).toEqual({submitted:5,played:1,failed:3,interrupted:1,pending:1,failures:{submitTimeout:1,ttsTimeout:1,ttsError:1,interrupted:1}});
 meter.invalidate();expect(meter.outcomes().pending).toBe(0);expect(meter.outcomes().interrupted).toBe(2);
 expect(meter.summary().find(r=>r.engine==='browser')?.turns).toBe(1);
 meter.reset();expect(meter.outcomes().submitted).toBe(0);
});
it('does not reuse a mic callback that preceded interruption',()=>{
 let t=0;const meter=createVoiceTiming(()=>++t);const id=meter.begin();
 meter.mark(id,'micRearmed');meter.mark(id,'playback','browser');meter.mark(id,'stopRequested');meter.mark(id,'stopReturned','browser');meter.mark(id,'micRearmed');
 expect(meter.summary()[0]?.metrics.rearm?.p50).toBe(1);
});
