import {NEMOTRON_LIGHTNING} from './model-ids.ts';
import type {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {GROQ_CHAT_MODELS, createGroqChat} from './groq-chat.ts';
import {modelLabConnection} from './model-lab-connection.ts';
import {createModelRouter} from './model-router.ts';

type Lane = keyof typeof GROQ_CHAT_MODELS;
type Provider = 'groq' | 'nvidia-matched' | 'nvidia-routed' | 'nvidia-lightning';
interface Scenario {
  id: string;
  lane: Lane;
  prompt: string;
  check: (answer: string) => boolean;
}

const records = Array.from({length: 100}, (_, index) => 'Kayıt ' + (index + 1) + ': ' + (index === 67 ? 'KEHRİBAR-579' : 'işlenmedi')).join('\n');
const cases: Scenario[] = [
  {id:'math',lane:'text',prompt:'137 ile 29 sayısını çarp. Yalnızca sonucu, ayraçsız rakamlarla yaz.',check:s=>s.trim()==='3973'},
  {id:'code',lane:'text',prompt:'JavaScript için [4,11,8].filter(x=>x%2===0).map(x=>x/2) çıktısını yalnızca bir JSON dizisi olarak yaz.',check:s=>s.replace(/\s/g,'')==='[2,4]'},
  {id:'context',lane:'text',prompt:records+'\n68 numaralı kaydın değerini başka hiçbir şey eklemeden aynen yaz.',check:s=>s.trim()==='KEHRİBAR-579'},
  {id:'explain',lane:'text',prompt:'Su döngüsünü bir öğrenciye Türkçe anlat. Buharlaşma, yoğunlaşma ve yağış sözcüklerini kullan. Toplam 50–90 kelime yaz.',check:s=>{const n=s.trim().split(/\s+/).length;return n>=50&&n<=90&&['buharlaşma','yoğunlaşma','yağış'].every(w=>s.toLocaleLowerCase('tr').includes(w));}},
  {id:'short',lane:'voice',prompt:'Türkiye’nin başkenti neresi? Kısa bir Türkçe cümleyle yanıtla.',check:s=>/ankara/i.test(s)&&s.length<160},
  {id:'followup',lane:'voice',prompt:'Bir saat önce değil, 25 dakika önce 14.10’da yola çıktım. Şu an saat kaç? Türkçe tek kısa cümle kur ve saati rakamla yaz.',check:s=>/14[.:]35/.test(s)&&s.length<160}
];

export async function measureStream(response: Response, started: number, expected: string, check: Scenario['check']) {
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    await response.body?.cancel();
    throw Error('HTTP_'+response.status);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', answer = '', identity = '', finish = '', done = false;
  let firstMs: number | null = null, sentenceMs: number | null = null;
  const elapsed = () => Math.round(performance.now()-started);
  function parse(line: string) {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data) return;
    if (data === '[DONE]') { done = true; return; }
    const frame = JSON.parse(data);
    if (frame.error) throw Error('STREAM_ERROR');
    if (frame.model) {
      identity = frame.model;
      if (identity !== expected) throw Error('MODEL_MISMATCH');
    }
    const choice = frame.choices?.[0];
    if (choice?.finish_reason) finish = choice.finish_reason;
    if (typeof choice?.delta?.content !== 'string') return;
    answer += choice.delta.content;
    if (answer.length > 32000) throw Error('OUTPUT_LIMIT');
    if (firstMs === null && answer.trim()) firstMs = elapsed();
    if (sentenceMs === null && /[!?…]|\.(?=\s|$)/u.test(answer)) sentenceMs = elapsed();
  }
  try {
    while (!done) {
      const chunk = await reader.read();
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value,{stream:true});
      if (buffer.length > 262144) throw Error('FRAME_LIMIT');
      const lines = buffer.split('\n');
      buffer = lines.pop()!;
      for (const line of lines) { parse(line); if(done) break; }
      if (chunk.done) { if (!done) parse(buffer); break; }
    }
    const totalMs = elapsed();
    if (!done || firstMs===null || identity!==expected) throw Error('INCOMPLETE');
    return {model:identity,firstMs,sentenceMs,totalMs,chars:answer.trim().length,finish,pass:check(answer)};
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

// Only fixed synthetic prompts, official hosts and an expiring operator-issued run.
// A private router exercises Hafize's routing preferences without teaching production from synthetic traffic.
export async function runProviderBenchmark(db: DatabaseSync, deadline: string, router: ReturnType<typeof createModelRouter>, textModel: string, voiceModel: string, isNvidiaRoute: boolean, groqTransport:typeof fetch=fetch) {
  const remaining = Date.parse(deadline)-Date.now();
  if (!(remaining>0 && remaining<=600000)) return;
  db.exec('CREATE TABLE IF NOT EXISTS provider_speed_runs (deadline TEXT PRIMARY KEY)');
  if (!db.prepare('INSERT OR IGNORE INTO provider_speed_runs VALUES (?)').run(deadline).changes) return;
  const direct = modelLabConnection(process.env).connection;
  const groq = createGroqChat(process.env.GROQ_API_KEY?.trim(),groqTransport);
  const run = deadline;
  const emit = (row: object) => console.info('hafize.provider_benchmark '+JSON.stringify({run,...row}));
  const overall = AbortSignal.timeout(remaining);
  const extended = process.env.HAFIZE_PROVIDER_BENCHMARK_PROFILE === 'extended';
  async function sample(test: Scenario, repetition: number, provider: Provider) {
    const started = performance.now();
    const timeout = AbortSignal.timeout(extended ? 60_000 : 25_000);
    const signal = AbortSignal.any([timeout,overall]);
    const voice = test.lane==='voice';
    let model = String(GROQ_CHAT_MODELS[test.lane]);
    const payload = {model,messages:[{role:'system',content:'Sen Hafize, Türkçe konuşan bir asistansın. Kullanıcının istediği biçimde yanıt ver.'},{role:'user',content:test.prompt}],stream:true,max_tokens:voice?768:2048,temperature:0};
    try {
      let response: Response | null;
      if (provider==='groq') {
        response = await groq.open(payload,signal,voice);
        if (!response) throw Error('NO_VERIFIED_FIRST_TEXT');
      } else {
        if (!direct) throw Error('NO_OFFICIAL_ENDPOINT');
        const send = (body: string, signal: AbortSignal) => fetch(direct.baseUrl+'/chat/completions',{
          method:'POST',redirect:'error',signal,headers:{Authorization:'Bearer '+direct.apiKey,'Content-Type':'application/json',Accept:'text/event-stream'},body
        });
        if (provider==='nvidia-lightning') {
          model=NEMOTRON_LIGHTNING;
          response=await send(JSON.stringify({...payload,model,chat_template_kwargs:{enable_thinking:false}}),signal);
        } else if (provider==='nvidia-matched') {
          response = await send(JSON.stringify({...payload,reasoning_effort:voice?'low':'medium'}),signal);
        } else {
          if (!isNvidiaRoute) throw Error('CUSTOM_GATEWAY');
          model = voice ? voiceModel : textModel;
          response = await router.send(JSON.stringify({...payload,model}),send,signal,undefined,voice);
          model = router.modelFor(response) || model;
        }
      }
      const result = await measureStream(response,started,model,test.check);
      emit({provider,id:test.id,lane:test.lane,repetition,...result});
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      const error = signal.aborted ? 'TIMEOUT' : /^(HTTP_\d+|MODEL_MISMATCH|INCOMPLETE|FRAME_LIMIT|OUTPUT_LIMIT|STREAM_ERROR|CUSTOM_GATEWAY|NO_[A-Z_]+)$/.test(message) ? message : 'REQUEST_ERROR';
      emit({provider,id:test.id,lane:test.lane,repetition,model,error,totalMs:Math.round(performance.now()-started)});
    }
  }
  if (extended) {
    const long = {...cases.find(test => test.id==='explain')!, id:'explain-2048'};
    const short = {...cases.find(test => test.id==='short')!, id:'two-simultaneous'};
    for (let round=1; round<=3 && !overall.aborted; round++) {
      const paired = round===2 ? 'nvidia-lightning' : 'nvidia-routed';
      await Promise.all([sample(long,round,'groq'), sample(long,round,paired)]);
      if (!overall.aborted) await sample(long,round,paired==='nvidia-routed'?'nvidia-lightning':'nvidia-routed');
      await delay(2000);
    }
    for (const provider of ['groq','nvidia-routed'] as const) {
      if (overall.aborted) break;
      await Promise.all([sample(short,1,provider),sample(short,2,provider)]);
    }
    emit({state:overall.aborted?'expired':'complete'});
    return;
  }
  for(let round=1;round<=3;round++) {
    const ordered = round===2 ? [...cases].reverse() : cases;
    for (const test of ordered) {
      if (overall.aborted) { emit({state:'expired'}); return; }
      const pair: Provider = round===2 ? 'nvidia-matched' : 'nvidia-routed';
      await Promise.all([sample(test,round,'groq'),sample(test,round,pair)]);
      if (overall.aborted) { emit({state:'expired'}); return; }
      await sample(test,round,pair==='nvidia-matched'?'nvidia-routed':'nvidia-matched');
      await delay(1200);
    }
  }
  emit({state:'complete'});
}


// Only an explicit, standalone provider speed comparison takes this path.
// No arbitrary prompts, model IDs, tool calls or write operations reach providers.
export function isDirectProviderComparison(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 600) return false;
  const s = value.normalize('NFC').toLocaleLowerCase('tr-TR');
  return /\b(?:nvidia|nıvıdıa|nvıdıa)\b/u.test(s) && /\bgroq\b/u.test(s) &&
    /hız|performans|benchmark|gecikme|test|karşılaştır/u.test(s) &&
    !/github|commit|merge|deploy|yayın|canlıya|geliştir|entegre|dosya|api anahtar|kurulum|değiştir|ekle|sil\b/u.test(s);
}

type QuickResult = {provider:string;lane:Lane;model:string;firstMs?:number;totalMs?:number;pass?:boolean;error?:string};

export function createQuickProviderComparison({
  env = process.env, send = fetch, now = Date.now
}: {env?:Record<string,string|undefined>;send?:typeof fetch;now?:()=>number} = {}) {
  let active = false;
  let nextAllowed = 0;
  const groq = createGroqChat(env.GROQ_API_KEY?.trim() || '',send,now);
  const direct = modelLabConnection(env).connection;
  return async (models:Record<Lane,string>, signal:AbortSignal):Promise<string> => {
    if (active || now() < nextAllowed) return 'Sağlayıcı hız testi zaten çalışıyor veya kısa kota koruması etkin. Yeni test başlatılmadı.';
    active = true;
    nextAllowed = now() + 30_000;
    const runAt = new Date(now()).toISOString();
    try {
      const selected = cases.filter(c=>c.id==='code'||c.id==='short');
      const rows = await Promise.all(selected.flatMap(test=>['Groq','NVIDIA'].map(async provider=>{
        const model = provider==='Groq'?GROQ_CHAT_MODELS[test.lane]:models[test.lane];
        const row:QuickResult={provider,lane:test.lane,model};
        const started=performance.now();
        const limit=AbortSignal.any([signal,AbortSignal.timeout(12_000)]);
        const messages=[{role:'system',content:'Türkçe yanıtla ve istenen biçime uy.'},{role:'user',content:test.prompt}];
        try {
          if(provider==='Groq'&&!groq.configured) throw Error('GROQ_NOT_CONFIGURED');
          if(provider==='NVIDIA'&&!direct) throw Error('NVIDIA_NOT_CONFIGURED');
          const max_tokens=test.lane==='voice'?768:2048;
          const response=provider==='Groq'
            ? await groq.open({messages,max_tokens,temperature:0},limit,test.lane==='voice')
            : await send(direct!.baseUrl+'/chat/completions',{method:'POST',redirect:'error',signal:limit,headers:{Authorization:'Bearer '+direct!.apiKey,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify({model,messages,stream:true,max_tokens,temperature:0})});
          if(!response) throw Error('NO_VERIFIED_FIRST_TEXT');
          const result=await measureStream(response,started,model,test.check);
          return {...row,firstMs:result.firstMs,totalMs:result.totalMs,pass:result.pass};
        } catch(e) {
          const code=e instanceof Error?e.message:'';
          return {...row,error:limit.aborted?'TIMEOUT':/^(HTTP_\d+|MODEL_MISMATCH|INCOMPLETE|FRAME_LIMIT|OUTPUT_LIMIT|STREAM_ERROR|NO_VERIFIED_FIRST_TEXT|GROQ_NOT_CONFIGURED|NVIDIA_NOT_CONFIGURED)$/.test(code)?code:'REQUEST_ERROR',totalMs:Math.round(performance.now()-started)};
        }
      })));
      console.info('hafize.provider_quick_test '+JSON.stringify({runAt,rows}));
      const table=rows.map(r=>'| '+r.provider+' | '+(r.lane==='text'?'Kodlama':'Kısa sohbet')+' | '+r.model+' | '+(r.firstMs===undefined?'—':r.firstMs+' ms')+' | '+r.totalMs+' ms | '+(r.error??(r.pass?'Doğru':'Yanlış'))+' |');
      return ['**Hafize sunucusundan gerçek Groq – NVIDIA testi**','Ölçüm: '+runAt,
        '| Sağlayıcı | Senaryo | Model | İlk görünür metin | Toplam | Sonuç |','|---|---|---|---:|---:|---|',...table,
        'İki sabit sentetik senaryo, her sağlayıcı için birer gerçek istek; farklı modeller kullanıldığı için donanım veya aynı model karşılaştırması değildir. Sesli senaryo yalnız metin üretimini ölçer, mikrofon/TTS gecikmesini içermez. Bu hızlı test kapsamlı yük testi veya token/s ölçümü değildir. Başarısız istekler hız kazananı sayılmaz.'].join('\n');
    } finally {active=false;}
  };
}
