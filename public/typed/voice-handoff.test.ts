import {describe,expect,it,vi,afterEach} from 'vitest';
import {installHandsFree,SESSION_LIMIT_MS,textAfterWakePhrase,containsWakePhrase} from './hands-free.ts';

function harness() {
  vi.useFakeTimers();
  const streams: any[]=[];
  class Speech {
    constructor(){streams.push(this);}
    start(){}
    stop(){}
    abort(){}
  }
  const element=()=>({
    value:'',textContent:'',disabled:false,hidden:true,click:vi.fn(),setAttribute:vi.fn(),
    addEventListener:vi.fn(),removeEventListener:vi.fn(),removeAttribute:vi.fn()
  });
  const mic=element(),input=element(),root=element();
  const nodes={'#micBtn':mic,'#messageInput':input,'#handsFreeToggle':element(),'#handsFreeIndicator':element()};
  const listeners=new Map();
  const doc={hidden:false,documentElement:root,querySelector:(key:keyof typeof nodes)=>nodes[key],
    addEventListener:(name:string,fn:Function)=>listeners.set(name,fn), removeEventListener:vi.fn()};
  const controller=installHandsFree(doc,{SpeechRecognition:Speech,setTimeout,clearTimeout});
  controller.enable();
  const wake=(stream=streams[0],isFinal=true)=>stream.onresult({results:[Object.assign([{transcript:'Hey Hâfize,Ankara nasıl?'}],{isFinal})]});
  return {controller,streams,mic,input,root,doc,listeners,wake};
}
afterEach(()=>vi.useRealTimers());

describe('Android and PWA voice handoff',()=>{
  it('recognizes accented Turkish and preserves command punctuation and capitalization',()=>{
    expect(containsWakePhrase('HEY HAFİZE!')).toBe(true);
    expect(containsWakePhrase('Hey Hâfize!')).toBe(true);
    expect(containsWakePhrase('Hafızaya ekle')).toBe(false);
    expect(textAfterWakePhrase('Hey Hâfize,Ankara nasıl?')).toBe('Ankara nasıl?');
    expect(textAfterWakePhrase('HEY HAFIZE—CBS haritası aç.','hey hafize')).toBe('CBS haritası aç.');
  });
  it('keeps partial results out of the draft and accepts end once',()=>{
    const h=harness();
    h.wake(h.streams[0],false);
    expect(h.input.value).toBe('');
    h.wake();
    expect(h.root.setAttribute).toHaveBeenCalledWith('data-hafize-edge','wake');
    h.streams[0].onend(); h.streams[0].onend();
    expect(h.mic.click).toHaveBeenCalledTimes(1);
    expect(h.input.value).toBe('Ankara nasıl?');
    h.controller.destroy();
    expect(h.root.removeAttribute).toHaveBeenCalledWith('data-hafize-edge');
  });
  it('does not hand a stale end callback to the next recorder',()=>{
    const h=harness();h.wake();
    vi.advanceTimersByTime(2000);
    expect(h.streams).toHaveLength(2);
    h.wake(h.streams[1]);
    h.streams[0].onend();
    expect(h.mic.click).not.toHaveBeenCalled();
    h.streams[1].onend();
    expect(h.mic.click).toHaveBeenCalledTimes(1);
    h.controller.destroy();
  });
  it('cancels the handoff when the tab hides or the speaker starts',()=>{
    for(const event of ['visibilitychange','hafize:voice-output-state']){
      const h=harness();h.wake();
      h.doc.hidden=event==='visibilitychange';
      h.listeners.get(event)({detail:{source:'voice-output',speaking:true}});
      h.streams[0].onend();
      expect(h.mic.click).not.toHaveBeenCalled();
      h.controller.destroy();
    }
  });
  it('enforces the announced 30 minutes even when background timers are delayed',()=>{
    expect(SESSION_LIMIT_MS).toBe(1800000);
    const h=harness();
    vi.setSystemTime(Date.now()+1800001);
    h.wake();
    expect(h.input.value).toBe('');
    expect(h.controller.isEnabled()).toBe(false);
    h.controller.destroy();
  });
});

it('keeps a pre-existing draft and never submits it on wake',()=>{
  const h=harness();
  h.input.value='Kişisel taslak';
  h.wake();
  h.streams[0].onend();
  expect(h.input.value).toBe('Kişisel taslak Ankara nasıl?');
  expect(h.mic.click).toHaveBeenCalledTimes(1);
  h.controller.destroy();
});
