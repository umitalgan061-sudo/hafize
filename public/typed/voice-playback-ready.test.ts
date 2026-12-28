import {afterEach,describe,expect,it,vi} from 'vitest';
import {playWavChunk} from './voice-library.ts';

class FakeAudio {
  currentTime=0;
  duration=1;
  playbackRate=1;
  volume=1;
  muted=false;
  src='';
  onended:(()=>void)|null=null;
  onerror:(()=>void)|null=null;
  setAttribute(){}
  play(){return Promise.resolve();}
  pause(){}
}

afterEach(()=>vi.unstubAllGlobals());

describe('voice WAV readiness callback',()=>{
  it('reports ready after synthesis completes and before playback starts',async()=>{
    vi.stubGlobal('Audio',FakeAudio);
    const order:string[]=[];
    const handle=playWavChunk(async()=>{order.push('load');return new Uint8Array([1,2,3]);},'Merhaba Hafize',{
      onready:()=>order.push('ready'),
      onstart:()=>order.push('start')
    });
    await vi.waitFor(()=>expect(order).toEqual(['load','ready','start']));
    handle.stop();
  });

  it('does not report readiness when the chunk is cancelled before loading finishes',async()=>{
    let release:(bytes:Uint8Array)=>void=()=>{};
    const load=new Promise<Uint8Array>(resolve=>{release=resolve;});
    const ready=vi.fn();
    const handle=playWavChunk(()=>load,'Merhaba',{onready:ready});
    handle.stop();
    release(new Uint8Array([1]));
    await Promise.resolve();
    await Promise.resolve();
    expect(ready).not.toHaveBeenCalled();
  });
});
