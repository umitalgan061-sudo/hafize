import {describe,it,expect,vi} from 'vitest';
import {createVoiceActivityGate,pcmTo16k,nimVoiceStatus,NimRecognition,NimCaptureSession} from './nim-voice.ts';
describe('configured NIM voice',()=>{
 it('keeps the start of a phrase and never uploads silence as a phrase',()=>{
  const gate=createVoiceActivityGate(16000);
  const silence=new Float32Array(1600),speech=new Float32Array(1600).fill(.06);
  for(let i=0;i<5;i++)expect(gate.push(silence).started).toBe(false);
  expect(gate.take()).toBeNull();expect(gate.push(speech).started).toBe(true);
  gate.push(speech);gate.push(speech);
  // Retain a 1.2-second pause; the batch endpoint closes at the 1.3-second hangover.
  for(let i=0;i<12;i++)expect(gate.push(silence).done).toBe(false);
  expect(gate.push(silence).done).toBe(true);expect(gate.take()!.length).toBeGreaterThan(1600*12);
  expect(pcmTo16k(new Float32Array(48000).fill(.5),48000)).toHaveLength(16000);
 });
 it('only offers actual configured Turkish languages and uses authenticated requests',async()=>{
  const fetch=vi.fn(async()=>Response.json({asr:true,asrLanguages:['en-US','tr-TR'],tts:true,ttsLanguages:['en']}));
  const root={HafizeAuth:{fetch}} as unknown as typeof globalThis;
  await expect(nimVoiceStatus(root)).resolves.toEqual({asrLanguage:'tr-TR',ttsLanguage:null});
  expect(fetch).toHaveBeenCalledWith('/api/nim-specialists',{signal:undefined});
  await expect(nimVoiceStatus({} as typeof globalThis)).resolves.toEqual({asrLanguage:null,ttsLanguage:null});
 });
 it('stops a stream that resolves after the recognition has been cancelled',async()=>{
  let resolve!: (s:MediaStream)=>void;const stop=vi.fn();
  const pending=new Promise<MediaStream>(r=>{resolve=r;});
  const root={navigator:{mediaDevices:{getUserMedia:()=>pending}},AudioContext:class{}} as unknown as typeof globalThis;
  const r=new NimRecognition(root,'tr');r.onend=vi.fn();r.start();r.abort();
  resolve({getTracks:()=>[{stop}]} as unknown as MediaStream);await Promise.resolve();await Promise.resolve();
  expect(stop).toHaveBeenCalledTimes(1);expect(r.onend).toHaveBeenCalledTimes(1);
 });
});

it('reuses one microphone for consecutive recognition turns and releases it on explicit session close',async()=>{
 const stop=vi.fn(),track={stop,addEventListener:vi.fn()};
 const getUserMedia=vi.fn(async()=>({getTracks:()=>[track]} as unknown as MediaStream));
 const node={connect:vi.fn(),disconnect:vi.fn(),onaudioprocess:null as ((e:unknown)=>void)|null};
 const ctx={sampleRate:16000,resume:async()=>{},close:async()=>{},createMediaStreamSource:()=>node,createScriptProcessor:()=>node,createGain:()=>({...node,gain:{value:1}}),destination:{}};
 const root={navigator:{mediaDevices:{getUserMedia}},AudioContext:class{constructor(){return ctx;}}} as unknown as typeof globalThis;
 const session=new NimCaptureSession(root),a={frame:vi.fn(),failed:vi.fn()},b={frame:vi.fn(),failed:vi.fn()};
 await expect(session.attach(a)).resolves.toBe(16000);session.detach(a);
 node.onaudioprocess?.({inputBuffer:{getChannelData:()=>new Float32Array(16)}});expect(a.frame).not.toHaveBeenCalled();
 await expect(session.attach(b)).resolves.toBe(16000);expect(getUserMedia).toHaveBeenCalledTimes(1);expect(stop).not.toHaveBeenCalled();
 node.onaudioprocess?.({inputBuffer:{getChannelData:()=>new Float32Array(16)}});expect(b.frame).toHaveBeenCalledTimes(1);
 session.close();expect(stop).toHaveBeenCalledTimes(1);expect(node.onaudioprocess).toBeNull();
});

describe('adaptive NIM batch endpoint gate',()=>{
 it('uses pre-roll, a two-frame onset for ordinary speech, and a lower continuation threshold',()=>{
  const gate=createVoiceActivityGate(16000,{silenceMs:500,maxSilenceMs:700});
  const ordinary=new Float32Array(1600).fill(.012);
  expect(gate.push(ordinary).started).toBe(false);
  expect(gate.push(ordinary).started).toBe(true);
  // This frame is quieter than the start threshold but remains above the continuation threshold.
  expect(gate.push(new Float32Array(1600).fill(.007)).done).toBe(false);
  for(let i=0;i<4;i++)expect(gate.push(new Float32Array(1600)).done).toBe(false);
  expect(gate.push(new Float32Array(1600)).done).toBe(true);
  expect(gate.take()).not.toBeNull();
 });

 it('keeps a one-second mid-sentence pause and resumes the same utterance',()=>{
  const gate=createVoiceActivityGate(16000);
  const speech=new Float32Array(1600).fill(.05),silence=new Float32Array(1600);
  expect(gate.push(speech).started).toBe(true);
  for(let i=0;i<10;i++)expect(gate.push(silence).done).toBe(false);
  expect(gate.push(speech).done).toBe(false);
  for(let i=0;i<12;i++)expect(gate.push(silence).done).toBe(false);
  expect(gate.push(silence).done).toBe(true);
  expect(gate.take()!.length).toBeGreaterThan(1600*22);
 });

 it('does not upload a short isolated transient as a user utterance',()=>{
  const gate=createVoiceActivityGate(16000);
  expect(gate.push(new Float32Array(1600).fill(.05)).started).toBe(true);
  let done=false;
  for(let i=0;i<13;i++)done=gate.push(new Float32Array(1600)).done;
  expect(done).toBe(true);
  expect(gate.take()).toBeNull();
 });
});

it('reports requested, supported and applied microphone processing separately without device identifiers',async()=>{
 const stop=vi.fn();
 const track={
  stop,readyState:'live',enabled:true,
  addEventListener:vi.fn(),
  getSettings:()=>({echoCancellation:true,noiseSuppression:false,autoGainControl:false,channelCount:1,sampleRate:48000,deviceId:'must-not-leak'})
 };
 const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
 const getUserMedia=vi.fn(async()=>stream as unknown as MediaStream);
 const source={connect:vi.fn(),disconnect:vi.fn()};
 const processor={connect:vi.fn(),disconnect:vi.fn(),onaudioprocess:null as ((event:unknown)=>void)|null};
 const gain={connect:vi.fn(),disconnect:vi.fn(),gain:{value:1}};
 const ctx={sampleRate:48000,resume:async()=>{},close:async()=>{},createMediaStreamSource:()=>source,createScriptProcessor:()=>processor,createGain:()=>gain,destination:{}};
 const root={navigator:{mediaDevices:{getUserMedia,getSupportedConstraints:()=>({echoCancellation:true,noiseSuppression:true,autoGainControl:false})}},AudioContext:class{constructor(){return ctx;}}} as unknown as typeof globalThis;
 const session=new NimCaptureSession(root),consumer={frame:vi.fn(),failed:vi.fn()};
 await session.attach(consumer);
 const diagnostics=session.getAudioDiagnostics();
 expect(diagnostics.requested).toEqual({echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1});
 expect(diagnostics.supported).toEqual({echoCancellation:true,noiseSuppression:true,autoGainControl:false});
 expect(diagnostics.applied).toEqual({echoCancellation:true,noiseSuppression:false,autoGainControl:false,channelCount:1,sampleRate:48000});
 expect(diagnostics.trackState).toBe('live');
 expect(JSON.stringify(diagnostics)).not.toContain('must-not-leak');
 session.close();
});
