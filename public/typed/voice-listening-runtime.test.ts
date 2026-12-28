import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInterimBargeInGate, createMicReleaseGate, installVoiceMode, isPlaybackEcho, readTranscript, SILENT_SWITCH_HINT, voiceEndOfTurnDelay } from './voice-mode.ts';

class FakeEl {
  dataset: Record<string, string> = {};
  style = { setProperty() {} };
  classList = { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } };
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(event?: unknown) => void>>();
  value = '';
  hidden = false;
  disabled = false;
  innerHTML = '';
  textContent = '';
  isConnected = true;
  options: FakeEl[] = [];
  clientWidth = 350;
  sent = 0;
  interrupted = 0;
  acceptsInterrupt = true;
  constructor(readonly kind = '') {}
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  getAttribute(key: string) { return this.attributes.get(key) ?? null; }
  removeAttribute(key: string) { this.attributes.delete(key); }
  addEventListener(name: string, fn: (event?: unknown) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) || []), fn]);
  }
  removeEventListener(name: string, fn: (event?: unknown) => void) {
    this.listeners.set(name, (this.listeners.get(name) || []).filter((value) => value !== fn));
  }
  fire(name: string, event?: unknown) { (this.listeners.get(name) || []).forEach((fn) => fn(event)); }
  append(child: FakeEl) { if (this.kind === 'select') this.options.push(child); }
  remove(index?: number) { if (typeof index === 'number') this.options.splice(index, 1); }
  querySelectorAll() { return [] as FakeEl[]; }
  querySelector() { return null; }
  dispatchEvent(event?: {type?:string}) {
    if(event?.type==='hafize:voice-interrupt'){this.interrupted++;return !this.acceptsInterrupt;}
    return true;
  }
  focus() {}
  requestSubmit() { this.sent += 1; }
}

function page(userAgent: string, navigatorExtra: Record<string, unknown> = {}) {
  const composer = new FakeEl();
  const input = new FakeEl();
  const mic = new FakeEl();
  const messages = new FakeEl();
  const body = new FakeEl('body');
  const template = new FakeEl();
  const elements = new Map<string, FakeEl>();
  const select = (selector: string) => {
    if (selector === '.vm-canvas') return null;
    if (!elements.has(selector)) elements.set(selector, new FakeEl(selector === '.vm-voice' ? 'select' : ''));
    return elements.get(selector)!;
  };
  template.querySelector = select as typeof template.querySelector;
  const events=new Map<string, Array<(event:any)=>void>>();
  const documentRef = {
    hidden: false,
    body,
    activeElement: body,
    documentElement: { dataset: {}, lang: 'tr' },
    querySelector: (selector: string) => selector === '#composer' ? composer
      : selector === '#messageInput' ? input : selector === '#micBtn' ? mic
      : selector === '#messages' ? messages : null,
    createElement: (tag: string) => tag === 'div' ? template : new FakeEl(),
    addEventListener(name:string,fn:(event:any)=>void) {events.set(name,[...(events.get(name)||[]),fn]);}, removeEventListener() {}, dispatchEvent(event?:{type?:string}) {events.get(event?.type||'')?.forEach(fn=>fn(event));return true;}
  };
  const recognizers: FakeRecognition[] = [];
  const observers: Array<() => void> = [];
  class FakeRecognition {
    lang = ''; continuous = false; interimResults = false; maxAlternatives = 0;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onresult: ((event: { results: unknown }) => void) | null = null;
    onerror: ((event: { error?: string }) => void) | null = null;
    onaudiostart: (() => void) | null = null;
    onspeechstart: (() => void) | null = null;
    onspeechend: (() => void) | null = null;
    stopCalls = 0;
    abortCalls = 0;
    constructor() { recognizers.push(this); }
    start() { this.onstart?.(); }
    stop() { this.stopCalls += 1; }
    abort() { this.abortCalls += 1; }
  }
  const root = {
    SpeechRecognition: FakeRecognition,
    speechSynthesis: { getVoices: () => [], addEventListener() {}, removeEventListener() {} },
    navigator: { userAgent, ...navigatorExtra },
    Event: class { constructor(readonly type: string) {} },
    CustomEvent: class { constructor(readonly type: string, readonly init: unknown) {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    matchMedia: () => ({ matches: true }),
    getComputedStyle: () => ({ fontSize: '18px' }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    MutationObserver: class {
      constructor(callback: () => void) { observers.push(callback); }
      observe() {}
      disconnect() {}
    },
    performance: { now: () => Date.now() }
  };
  const controller = installVoiceMode(documentRef as unknown as Document, root as unknown as typeof globalThis);
  if (!controller) throw Error('voice controller was not installed');
  return { controller, recognizers, elements, composer, input, documentRef,
    emit:(name:string,detail:unknown)=>events.get(name)?.forEach(fn=>fn({detail})),
    notify: () => observers.forEach((callback) => callback()) };
}
const result = (transcript: string, isFinal: boolean) =>
  [Object.assign([{ transcript }], { isFinal })];

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('real speech recognition instead of a fake recording indicator', () => {
  it('shows verified speech detection and interim words, then sends the naturally-ended iPhone turn', async () => {
    const p = page('Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) Mobile/15E148');
    p.controller.open();
    const rec = p.recognizers[0];
    const status = p.elements.get('.vm-status')!;
    const caption = p.elements.get('.vm-cap-before')!;
    expect(rec.continuous).toBe(false);
    expect(status.textContent).toBe('Dinliyorum…');
    rec.onspeechstart?.();
    expect(status.textContent).toContain('Sesini algıladım');
    rec.onresult?.({ results: result('Hafize naber', false) });
    expect(caption.textContent).toBe('Hafize naber');
    expect(status.textContent).toBe('Dinliyorum…');

    rec.onresult?.({ results: result('Hafize naber', true) });
    await vi.advanceTimersByTimeAsync(850);
    expect(rec.stopCalls).toBe(0); // Safari must be allowed to end itself.
    rec.onend?.();
    expect(p.composer.sent).toBe(1);
    expect(p.input.value).toBe('Hafize naber');
    p.controller.destroy();
  });

  it('does not automatically abort a quiet first session after the diagnostics threshold', async () => {
    const p = page('Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) Mobile/15E148');
    p.controller.open();
    const rec = p.recognizers[0];
    await vi.advanceTimersByTimeAsync(14_100);
    expect(rec.abortCalls).toBe(0);
    expect(p.elements.get('.vm-status')?.textContent).toContain('ses tanınmadı');
    expect(p.controller.state()).toBe('listening');
    p.controller.destroy();
  });

  it('retries an iPhone recognizer that becomes deaf after a completed conversational turn', async () => {
    const p = page('Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) Mobile/15E148');
    p.controller.open();
    const first = p.recognizers[0];
    first.onresult?.({ results: result('Merhaba', true) });
    first.onend?.();
    expect(p.composer.sent).toBe(1);

    // Simulate the assistant request becoming busy and then completing; when
    // no speech output is available the next listening turn opens on its own.
    p.input.disabled = true; p.notify();
    p.input.disabled = false; p.notify();
    const second = p.recognizers[1];
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    expect(second.continuous).toBe(false);

    // Safari bug: onstart succeeds but no speech/result/error/end ever arrives.
    await vi.advanceTimersByTimeAsync(14_100);
    expect(second.abortCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(p.recognizers[2]).toBeDefined();
    expect(p.controller.state()).toBe('listening');
    p.controller.destroy();
  });

  it('ends a desktop utterance quickly while keeping recognition continuous', async () => {
    const p = page('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/132.0');
    p.controller.open();
    const rec = p.recognizers[0];
    expect(rec.continuous).toBe(true);
    rec.onresult?.({ results: result('Bugün nasılsın', true) });
    await vi.advanceTimersByTimeAsync(700);
    expect(rec.stopCalls).toBe(1);
    p.controller.destroy();
  });

  it('submits a finalized desktop phrase after a short, bounded pause', async () => {
    const p = page('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/132.0');
    p.controller.open();
    const rec = p.recognizers[0];
    rec.onresult?.({ results: result('Nasılsın', true) });
    await vi.advanceTimersByTimeAsync(500);
    expect(rec.stopCalls).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(rec.stopCalls).toBe(1);
    rec.onend?.();
    expect(p.composer.sent).toBe(1);
    p.controller.destroy();
  });
});

describe('overlapping microphone and assistant audio',()=>{
 it('filters exact and near verbatim playback without discarding a different phrase',()=>{
  expect(isPlaybackEcho('Bugün hava çok güzel','Bugün hava çok güzel. İstersen yürüyelim.')).toBe(true);
  expect(isPlaybackEcho('Bugün hava çok güzel gerçekten harika','Bugün hava çok güzel gerçekten harikaydı')).toBe(false);
  expect(isPlaybackEcho('Peki yarın ne yapacağız','Bugün hava çok güzel')).toBe(false);
 });
 it('re-arms while the request is busy, keeps listening during speech on desktop, and interrupts with a distinct final phrase',async()=>{
  const p=page('Windows Chrome');
  p.controller.open();
  p.recognizers[0].onresult?.({results:result('Merhaba',true)});
  p.recognizers[0].onend?.();
  p.input.disabled=true;p.notify();
  const overlap=p.recognizers[1];expect(overlap).toBeDefined();
  p.emit('hafize:voice-output-state',{source:'voice-output',speaking:true,origin:'voice-mode'});
  p.emit('hafize:voice-output-progress',{source:'voice-output',origin:'voice-mode',text:'Bugün hava çok güzel.',charIndex:-1,charLength:0});
  expect(p.controller.state()).toBe('speaking');expect(overlap.abortCalls).toBe(0);
  overlap.onresult?.({results:result('Bugün hava çok güzel',true)});
  overlap.onend?.();
  expect(p.composer.sent).toBe(1);
  await vi.advanceTimersByTimeAsync(750);
  const next=p.recognizers[2];expect(next).toBeDefined();
  next.onresult?.({results:result('Bir dakika başka bir şey soracağım',true)});
  next.onend?.();
  expect(p.composer.interrupted).toBe(1);
  expect(p.composer.sent).toBe(1);
  p.input.disabled=false;p.notify();
  expect(p.composer.sent).toBe(2);
  expect(p.input.value).toBe('Bir dakika başka bir şey soracağım');
  p.controller.destroy();
 });
 it('stops microphone on close even during playback',()=>{
  const p=page('iPhone Mobile');p.controller.open();
  p.emit('hafize:voice-output-state',{source:'voice-output',speaking:true,origin:'voice-mode'});
  const rec=p.recognizers[0];p.controller.close();
  expect(rec.abortCalls).toBe(1);expect(p.controller.state()).toBe('closed');
 });
});

describe('stable interim barge-in evidence',()=>{
 it('requires two meaningful and consistent interim snapshots, and resets on instability',()=>{
  const gate=createInterimBargeInGate();
  expect(gate.observe('eee')).toBe(false);
  expect(gate.observe('ııı')).toBe(false);
  expect(gate.observe('Hayır')).toBe(false);
  expect(gate.observe('Hayır, yarınki havayı')).toBe(true);
  gate.reset();
  expect(gate.observe('Bir dakika')).toBe(false);
  expect(gate.observe('Hava bugün güzel')).toBe(false);
  expect(gate.observe('Hava bugün güzel')).toBe(true);
  gate.reset();
  expect(gate.observe('dur')).toBe(false);
  expect(gate.observe('dur')).toBe(true);
 });

 it('silences desktop TTS after stable interim speech, without submitting until final ASR',()=>{
  const p=page('Windows Chrome');p.controller.open();
  p.recognizers[0].onresult?.({results:result('Merhaba',true)});p.recognizers[0].onend?.();
  p.input.disabled=true;p.notify();
  const rec=p.recognizers[1];expect(rec).toBeDefined();
  let stopEvents=0;p.documentRef.addEventListener('hafize:voice-output-stop',()=>{stopEvents++;});
  p.emit('hafize:voice-output-state',{source:'voice-output',speaking:true,origin:'voice-mode'});
  p.emit('hafize:voice-output-progress',{source:'voice-output',origin:'voice-mode',text:'Şimdi sana planın ilk bölümünü anlatacağım.',charIndex:-1,charLength:0});
  rec.onresult?.({results:result('Hayır',false)});
  expect(stopEvents).toBe(0);expect(p.composer.sent).toBe(1);
  rec.onresult?.({results:result('Hayır yarınki havayı soruyorum',false)});
  expect(stopEvents).toBe(1);
  expect(p.controller.state()).toBe('listening');
  expect(p.composer.sent).toBe(1);
  expect(p.composer.interrupted).toBe(0);
  rec.onresult?.({results:result('Hayır yarınki havayı soruyorum',true)});
  rec.onend?.();
  expect(p.composer.interrupted).toBe(1);
  expect(p.composer.sent).toBe(1);
  p.input.disabled=false;p.notify();
  expect(p.composer.sent).toBe(2);
  expect(p.input.value).toBe('Hayır yarınki havayı soruyorum');
  p.controller.destroy();
 });

 it('retains interim words beside earlier finalized ASR text for stable barge-in evidence',()=>{
  const first=readTranscript([...result('Önceki sözler',true),...result('Hayır yarınki',false)]);
  const second=readTranscript([...result('Önceki sözler',true),...result('Hayır yarınki havayı soruyorum',false)]);
  expect(first.final).toBe('Önceki sözler');
  expect(first.interim).toBe('Hayır yarınki');
  expect(second.final).toBe('Önceki sözler');
  expect(second.interim).toBe('Hayır yarınki havayı soruyorum');
  const gate=createInterimBargeInGate();
  expect(gate.observe(first.interim)).toBe(false);
  expect(gate.observe(second.interim)).toBe(true);
 });

 it('does not silence TTS for playback echo or one unstable interim guess',()=>{
  const p=page('Windows Chrome');p.controller.open();
  p.recognizers[0].onresult?.({results:result('Merhaba',true)});p.recognizers[0].onend?.();
  p.input.disabled=true;p.notify();
  const rec=p.recognizers[1];let stopEvents=0;
  p.documentRef.addEventListener('hafize:voice-output-stop',()=>{stopEvents++;});
  p.emit('hafize:voice-output-state',{source:'voice-output',speaking:true,origin:'voice-mode'});
  p.emit('hafize:voice-output-progress',{source:'voice-output',origin:'voice-mode',text:'Bugün hava çok güzel.',charIndex:-1,charLength:0});
  rec.onresult?.({results:result('Bugün hava çok güzel',false)});
  expect(stopEvents).toBe(0);
  rec.onresult?.({results:result('Yarın',false)});
  expect(stopEvents).toBe(0);
  expect(p.controller.state()).toBe('speaking');
  p.controller.destroy();
 });
});

describe('accurate natural interruption',()=>{
 it('recognizes reordered words as distinct speech and waits longer after an unfinished phrase',()=>{
  expect(isPlaybackEcho('yarın bugün akşam sabah ben sen biz','bugün yarın sabah akşam sen ben biz')).toBe(false);
  expect(isPlaybackEcho('bugün hava çok güzel birlikte parka gidelim','bugün hava çok güzel birlikte parka gidelim')).toBe(true);
  expect(isPlaybackEcho('bugün hava çok güzel birlikte parka gidelm','bugün hava çok güzel birlikte parka gidelim')).toBe(true);
  expect(isPlaybackEcho('bugün hava çok güzel birlikte parka gitmeyelim','bugün hava çok güzel birlikte parka gidelim')).toBe(false);
  expect(voiceEndOfTurnDelay('Sana bir şey soracağım çünkü',false)).toBeGreaterThan(voiceEndOfTurnDelay('Nasılsın?',false));
  expect(voiceEndOfTurnDelay('Nasılsın?',false)).toBe(550);
  expect(voiceEndOfTurnDelay('Nasılsın?',false)).toBeGreaterThanOrEqual(450);
  expect(voiceEndOfTurnDelay('Nasılsın?',false)).toBeLessThanOrEqual(700);
  expect(voiceEndOfTurnDelay('Sana bir şey soracağım çünkü',false)).toBe(1300);
  expect(voiceEndOfTurnDelay('Nasılsın?',true)).toBe(2400);
  expect(voiceEndOfTurnDelay('Sana bir şey soracağım ama',false)).toBeGreaterThan(voiceEndOfTurnDelay('Nasılsın?',false));
  for (const unfinished of ['Bir de şunu söyleyeyim ki','Bunu hem','Bunu sana anlatacağım diye','Bunu özellikle','Yarın gelirim gibi']) {
   expect(voiceEndOfTurnDelay(unfinished,false),unfinished).toBe(1300);
  }
  expect(voiceEndOfTurnDelay('Bir de şunu söyleyeyim ki',true)).toBe(3600);
 });
 it('stops audio on a distinct finalized phrase but waits for the complete turn',()=>{
  const p=page('Windows Chrome');p.controller.open();
  p.recognizers[0].onresult?.({results:result('Merhaba',true)});p.recognizers[0].onend?.();
  p.input.disabled=true;p.notify();
  p.emit('hafize:voice-output-state',{source:'voice-output',speaking:true,origin:'voice-mode'});
  p.emit('hafize:voice-output-progress',{source:'voice-output',origin:'voice-mode',text:'Bugün hava çok güzel.',charIndex:-1,charLength:0});
  const rec=p.recognizers[1];
  rec.onresult?.({results:result('Bir dakika',false)});
  expect(p.controller.state()).toBe('speaking');expect(p.composer.sent).toBe(1);
  rec.onresult?.({results:result('Bir dakika',true)});
  expect(p.controller.state()).toBe('listening');expect(p.composer.sent).toBe(1);
  rec.onresult?.({results:[...result('Bir dakika',true),...result('sana bir şey soracağım',true)]});
  rec.onend?.();
  expect(p.composer.interrupted).toBe(1);expect(p.composer.sent).toBe(1);
  p.input.disabled=false;p.notify();expect(p.input.value).toBe('Bir dakika sana bir şey soracağım');
  p.controller.destroy();
 });
 it('does not send a provisional transcription that never became final',async()=>{
  const p=page('iPhone Mobile');p.controller.open();
  p.recognizers[0].onresult?.({results:result('belirsiz kelime',false)});p.recognizers[0].onend?.();
  expect(p.composer.sent).toBe(0);
  await vi.advanceTimersByTimeAsync(750);
  expect(p.recognizers[1]).toBeDefined();p.controller.destroy();
 });
});

it('does not silently send only the first half of a sentence when the rest is provisional',async()=>{
 const p=page('iPhone Mobile');p.controller.open();
 p.recognizers[0].onresult?.({results:[...result('Borsa günlüğünü',true),...result('sadece incele',false)]});
 p.recognizers[0].onend?.();expect(p.composer.sent).toBe(0);
 await vi.advanceTimersByTimeAsync(750);expect(p.recognizers[1]).toBeDefined();
 p.controller.destroy();
});


it('keeps finalized speech queued when an ongoing task declines implicit interruption',()=>{
 const p=page('Android Chrome');p.controller.open();
 p.recognizers[0].onresult?.({results:result('Merhaba',true)});p.recognizers[0].onend?.();
 p.input.disabled=true;p.composer.acceptsInterrupt=false;p.notify();
 p.recognizers[1].onresult?.({results:result('Başka bir şey soracağım',true)});p.recognizers[1].onend?.();
 expect(p.composer.interrupted).toBe(1);expect(p.composer.sent).toBe(1);
 expect(p.elements.get('.vm-status')?.textContent).toContain('önceki işlem sürüyor');
 p.input.disabled=false;p.notify();
 expect(p.composer.sent).toBe(2);expect(p.input.value).toBe('Başka bir şey soracağım');
 p.controller.destroy();
});

describe('adaptive Turkish endpoint fallback',()=>{
 it.each(['Bugün işe gittim ama...', 'Bir şey söyleyeceğim…', 'Sana soracağım çünkü:', 'Öncelikle mesela;', 'Hayır', 'Yok', 'Pardon', 'Aslında'])('allows a longer pause for %s',text=>{
  expect(voiceEndOfTurnDelay(text,false)).toBeGreaterThan(voiceEndOfTurnDelay('Nasılsın?',false));
  expect(voiceEndOfTurnDelay(text,true)).toBeGreaterThan(voiceEndOfTurnDelay('Nasılsın?',true));
 });
 it.each(['Windows Chrome','Android Chrome'])('does not shorten a conjunction pause on %s',async ua=>{
  const p=page(ua);p.controller.open();const rec=p.recognizers[0];
  rec.onresult?.({results:result('Bugün işe gittim ama...',true)});
  rec.onspeechstart?.();rec.onspeechend?.();
  await vi.advanceTimersByTimeAsync(1000);expect(rec.stopCalls).toBe(0);
  rec.onresult?.({results:result('Bugün işe gittim ama çok yoruldum',true)});
  await vi.advanceTimersByTimeAsync(600);expect(rec.stopCalls).toBe(1);
  rec.onend?.();expect(p.composer.sent).toBe(1);
  expect(p.input.value).toBe('Bugün işe gittim ama çok yoruldum');
  p.controller.destroy();
 });
 it('gives provisional words extra time to finalize after speechend',async()=>{
  const p=page('Android Chrome');p.controller.open();const rec=p.recognizers[0];
  rec.onresult?.({results:[...result('Bana',true),...result('bir şey anlat',false)]});
  rec.onspeechend?.();
  await vi.advanceTimersByTimeAsync(1000);expect(rec.stopCalls).toBe(0);
  rec.onresult?.({results:result('Bana bir şey anlat',true)});
  await vi.advanceTimersByTimeAsync(600);expect(rec.stopCalls).toBe(1);
  rec.onend?.();expect(p.composer.sent).toBe(1);
  expect(p.input.value).toBe('Bana bir şey anlat');p.controller.destroy();
 });
});

describe('phone playback is audible: the microphone yields while Hafize speaks',()=>{
 const speaking=(p:ReturnType<typeof page>,on:boolean)=>p.emit('hafize:voice-output-state',{source:'voice-output',speaking:on,origin:on?'voice-mode':''});
 it.each(['Android Chrome'])('closes the microphone for the reply and reopens it afterwards on %s',async ua=>{
  const p=page(ua);p.controller.open();
  p.recognizers[0].onresult?.({results:result('Merhaba',true)});p.recognizers[0].onend?.();
  await vi.advanceTimersByTimeAsync(1000);
  p.input.disabled=true;p.notify();
  const preparing=p.recognizers.at(-1)!;expect(preparing).toBeDefined();
  const before=p.recognizers.length;
  speaking(p,true);
  expect(p.controller.state()).toBe('speaking');
  expect(preparing.abortCalls).toBe(1);
  expect(p.elements.get('.vm-status')?.textContent).toBe('Hafize konuşuyor · sözünü kesmek için küreye dokun');
  p.input.disabled=false;p.notify();
  await vi.advanceTimersByTimeAsync(5000);
  expect(p.recognizers.length).toBe(before);
  speaking(p,false);
  await vi.advanceTimersByTimeAsync(700);
  expect(p.recognizers.length).toBe(before+1);
  expect(p.controller.state()).toBe('listening');
  p.controller.destroy();
 });
 it('keeps the iPhone microphone closed from sending until the reply has been spoken, then reopens it',async()=>{
  const p=page('iPhone Mobile');p.controller.open();
  p.recognizers[0].onresult?.({results:result('Merhaba',true)});p.recognizers[0].onend?.();
  const before=p.recognizers.length;
  p.input.disabled=true;p.notify();
  await vi.advanceTimersByTimeAsync(3000);
  expect(p.recognizers.length).toBe(before);
  speaking(p,true);
  expect(p.controller.state()).toBe('speaking');
  expect(p.elements.get('.vm-status')?.textContent).toBe('Hafize konuşuyor · sözünü kesmek için küreye dokun');
  p.input.disabled=false;p.notify();
  await vi.advanceTimersByTimeAsync(5000);
  expect(p.recognizers.length).toBe(before);
  speaking(p,false);
  await vi.advanceTimersByTimeAsync(700);
  expect(p.recognizers.length).toBe(before+1);
  expect(p.controller.state()).toBe('listening');
  p.controller.destroy();
 });
 it('lets a tap on the orb open the iPhone microphone while a long reply is still being prepared',()=>{
  const p=page('iPhone Mobile');p.controller.open();
  p.recognizers[0].onresult?.({results:result('Merhaba',true)});p.recognizers[0].onend?.();
  p.input.disabled=true;p.notify();
  const before=p.recognizers.length;
  p.elements.get('.vm-orb')!.fire('click');
  expect(p.recognizers.length).toBe(before+1);
  p.controller.destroy();
 });
 it('still lets a tap on the orb interrupt Hafize and listen on iPhone',()=>{
  const p=page('iPhone Mobile');p.controller.open();
  p.recognizers[0].onresult?.({results:result('Merhaba',true)});p.recognizers[0].onend?.();
  speaking(p,true);
  const before=p.recognizers.length;
  p.elements.get('.vm-orb')!.fire('click');
  expect(p.recognizers.length).toBe(before+1);
  p.controller.destroy();
 });
 it('warns once that the silent switch mutes the browser voice on iPhone, and never on desktop',()=>{
  const timing=(p:ReturnType<typeof page>)=>p.emit('hafize:voice-stage-timing',{origin:'voice-mode',turn:1,engine:'browser',stage:'ttsRequested'});
  const p=page('iPhone Mobile');p.controller.open();
  timing(p);speaking(p,true);
  expect(p.elements.get('.vm-status')?.textContent).toBe(SILENT_SWITCH_HINT);
  speaking(p,false);timing(p);speaking(p,true);
  expect(p.elements.get('.vm-status')?.textContent).toBe('Hafize konuşuyor · sözünü kesmek için küreye dokun');
  p.controller.destroy();
  const d=page('Windows Chrome');d.controller.open();timing(d);speaking(d,true);
  expect(d.elements.get('.vm-status')?.textContent).not.toBe(SILENT_SWITCH_HINT);
  expect(d.recognizers[0].abortCalls).toBe(0);
  d.controller.destroy();
 });
});

describe('iPhone audio route follows the conversation',()=>{
 it('lets the phone choose the session while listening, names playback to speak and gives it back afterwards',async()=>{
  const audioSession={type:'auto'};
  const p=page('iPhone Mobile',{audioSession});
  p.controller.open();
  expect(audioSession.type).toBe('auto');
  p.recognizers[0].onresult?.({results:result('Merhaba',true)});p.recognizers[0].onend?.();
  p.emit('hafize:voice-output-state',{source:'voice-output',speaking:true,origin:'voice-mode'});
  expect(audioSession.type).toBe('playback');
  p.input.disabled=false;p.notify();
  p.emit('hafize:voice-output-state',{source:'voice-output',speaking:false,origin:''});
  await vi.advanceTimersByTimeAsync(700);
  expect(audioSession.type).toBe('auto');
  expect(p.recognizers.length).toBe(2);
  p.controller.close();
  expect(audioSession.type).toBe('auto');
 });
 it('leaves desktop browsers and browsers without the API alone',()=>{
  const audioSession={type:'auto'};
  const d=page('Windows Chrome',{audioSession});d.controller.open();
  d.emit('hafize:voice-output-state',{source:'voice-output',speaking:true,origin:'voice-mode'});
  expect(audioSession.type).toBe('auto');d.controller.destroy();
  const old=page('iPhone Mobile');old.controller.open();
  expect(()=>old.emit('hafize:voice-output-state',{source:'voice-output',speaking:true,origin:'voice-mode'})).not.toThrow();
  old.controller.destroy();
 });
});

describe('replies wait for the iPhone microphone to be released',()=>{
 const gate=(enabled:boolean)=>{
  let t=0,busy=true;const timers:Array<{at:number;fn:()=>void}>=[];const fired:string[]=[];
  const g=createMicReleaseGate({enabled:()=>enabled,busy:()=>busy,now:()=>t,waitMs:900,schedule:(fn,ms)=>timers.push({at:t+ms,fn})});
  const tick=(ms:number)=>{const end=t+ms;while(true){timers.sort((a,b)=>a.at-b.at);const next=timers[0];if(!next||next.at>end)break;timers.shift();t=next.at;next.fn();}t=end;};
  return {g,fired,tick,release:()=>{busy=false;}};
 };
 it('plays at once when nothing is capturing or on other phones',()=>{
  const off=gate(false);off.g.run(()=>off.fired.push('a'));expect(off.fired).toEqual(['a']);
  const on=gate(true);on.release();on.g.run(()=>on.fired.push('a'));expect(on.fired).toEqual(['a']);
 });
 it('holds replies in order until the capture ends',()=>{
  const x=gate(true);
  x.g.run(()=>x.fired.push('first'));x.g.run(()=>x.fired.push('second'));
  expect(x.fired).toEqual([]);expect(x.g.pending()).toBe(true);
  x.tick(200);expect(x.fired).toEqual([]);
  x.release();x.tick(40);
  expect(x.fired).toEqual(['first','second']);expect(x.g.pending()).toBe(false);
 });
 it('never holds a reply longer than the wait, and drops a cancelled one',()=>{
  const x=gate(true);let alive=true;
  x.g.run(()=>x.fired.push('cancelled'),()=>alive);x.g.run(()=>x.fired.push('kept'));
  alive=false;x.tick(950);
  expect(x.fired).toEqual(['kept']);
 });
});

describe('finalized ASR is carried across a recognizer re-arm',()=>{
 it('joins a finalized prefix to the next final continuation as one user turn',async()=>{
  const p=page('Windows Chrome');p.controller.open();
  const first=p.recognizers[0];
  first.onresult?.({results:[...result('Yarın Ankara’ya gideceğim',true),...result('ama',false)]});
  first.onend?.();
  expect(p.composer.sent).toBe(0);
  await vi.advanceTimersByTimeAsync(750);
  const next=p.recognizers[1];expect(next).toBeDefined();
  next.onresult?.({results:result('Perşembe günü gitmek istiyorum',true)});
  next.onend?.();
  expect(p.composer.sent).toBe(1);
  expect(p.input.value).toBe('Yarın Ankara’ya gideceğim Perşembe günü gitmek istiyorum');
  p.controller.destroy();
 });

 it('flushes only finalized text after a bounded pause when no continuation arrives',async()=>{
  const p=page('Windows Chrome');p.controller.open();
  const first=p.recognizers[0];
  first.onresult?.({results:[...result('Üç tane istiyorum',true),...result('hayır',false)]});
  first.onend?.();
  expect(p.composer.sent).toBe(0);
  await vi.advanceTimersByTimeAsync(1400);
  expect(p.composer.sent).toBe(1);
  expect(p.input.value).toBe('Üç tane istiyorum');
  p.controller.destroy();
 });
});
