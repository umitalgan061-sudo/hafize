// @vitest-environment node
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {modeRoundBudget,needsTools,understandRequest,type Decision} from './request-understanding.ts';

type Case={id:string;category:string;text:string;history?:string[];tools?:string[];decisions?:Decision[];expect:Record<string,any>};
const load=(name:string):Case[]=>JSON.parse(readFileSync(new URL('../evals/intent/'+name+'.json',import.meta.url),'utf8')).cases;

/** Returns what differs from the case's expectation; empty means the case passed. */
function check(c:Case):string[]{
  const r=understandRequest(c.text,{history:c.history,availableTools:c.tools,decisions:c.decisions});const e=c.expect;const bad:string[]=[];
  if(e.intents){const single=e.intents.length===1&&!e.exact;
    if(single?r.primary!==e.intents[0]:!e.intents.every((i:string)=>r.intents.includes(i as never)))bad.push('intents '+r.intents.join(','));
    if(e.exact&&r.intents.length!==e.intents.length)bad.push('extra '+r.intents.join(','));}
  for(const key of ['references','clarify','preference','mode'] as const)if(key in e&&r[key]!==e[key])bad.push(key+'='+String(r[key]));
  if('conflict' in e&&JSON.stringify(r.conflicts)!==JSON.stringify(e.conflict?[e.conflict]:[]))bad.push('conflicts='+r.conflicts.join(','));
  if('unavailable' in e&&JSON.stringify([...r.unavailable].sort())!==JSON.stringify([...e.unavailable].sort()))bad.push('unavailable='+r.unavailable.join(','));
  return bad;
}
function score(cases:Case[]){
  const per=new Map<string,{n:number;ok:number}>();const misses:string[]=[];
  for(const c of cases){const bad=check(c);const row=per.get(c.category)??{n:0,ok:0};row.n++;if(bad.length)misses.push(c.id+': '+bad.join('; '));else row.ok++;per.set(c.category,row);}
  return {per,misses,accuracy:(cases.length-misses.length)/cases.length};
}

describe('Turkish request understanding: acceptance scenarios',()=>{
  const cases=load('tr-acceptance');
  it('covers at least 100 scenarios across the ten understanding areas and tool availability',()=>{
    expect(cases.length).toBeGreaterThanOrEqual(100);
    expect(new Set(cases.map(c=>c.id)).size).toBe(cases.length);
    expect(new Set(cases.map(c=>c.category))).toEqual(new Set(['dolayli','yazim','eksik','gonderme','coklu','tercih','baglamsal','proje','teknik','tutarlilik','arac']));
  });
  it('passes at least 95 % overall and 80 % in every area',()=>{
    const {per,misses,accuracy}=score(cases);
    for(const [category,row] of per)expect(row.ok/row.n,category+'\n'+misses.join('\n')).toBeGreaterThanOrEqual(0.8);
    expect(accuracy,misses.join('\n')).toBeGreaterThanOrEqual(0.95);
  });
  it('stays at or above 90 % on the separately written holdout set',()=>{
    const {misses,accuracy}=score(load('tr-holdout'));
    expect(accuracy,misses.join('\n')).toBeGreaterThanOrEqual(0.9);
  });
  // Development sets: their misses were seen while writing the rules, so they guard against regressions.
  // tr-holdout-2 first run 34/44, tr-holdout-3 first run 69/102 (written before the normalization work),
  // tr-holdout-4 first run 42/58 as the test set; it became a development set for the situation rules,
  // written with tr-dev-5 (first run 14/53).
  it('keeps the development sets at their measured level',()=>{
    for(const [name,size,floor] of [['tr-holdout-2',44,44],['tr-holdout-3',102,101],['tr-holdout-4',58,58],['tr-dev-5',53,53]] as const){
      const cases=load(name);expect(cases.length).toBe(size);
      const {misses,accuracy}=score(cases);
      expect(accuracy,name+'\n'+misses.join('\n')).toBeGreaterThanOrEqual(floor/size);
    }
  });
  // Test set, written before the situation rules and never used to write them. Measured before the
  // work (63/80) and once after it (68/80, 85 %). The floor only stops a regression; it is not a target
  // the rules were fitted to, and its misses are left as they are.
  it('keeps the measurement on the untuned test set',()=>{
    const cases=load('tr-holdout-5');
    expect(cases.length).toBe(80);
    const {misses,accuracy}=score(cases);
    expect(accuracy,misses.join('\n')).toBeGreaterThanOrEqual(68/80);
  });
  it('keeps the sets apart and holds at least 300 scenarios',()=>{
    const splits=JSON.parse(readFileSync(new URL('../evals/intent/splits.json',import.meta.url),'utf8'));
    const test=new Set<string>(splits.test);
    for(const name of [...splits.train,...splits.dev])expect(test.has(name),name).toBe(false);
    const key=(c:Case)=>c.text.toLocaleLowerCase('tr-TR')+'|'+(c.history??[]).join('|');
    const seen=new Set<string>();let total=0;
    for(const name of new Set<string>([...splits.train,...splits.dev]))for(const c of load(name)){total++;seen.add(key(c));}
    // A test case must not also be a training or development case, or the test measures memory.
    for(const name of splits.test)for(const c of load(name)){total++;expect(seen.has(key(c)),'test case also seen: '+c.text).toBe(false);}
    expect(total).toBeGreaterThanOrEqual(300);
  });
});

describe('request understanding details',()=>{
  const decisions:Decision[]=[{id:'free-only',summary:'Ücretli plana geçilmeyecek',avoid:[['plan','yukselt']]}];
  it('reports no tool as unavailable when the run did not say which tools it has',()=>{
    expect(understandRequest('Son maillerimi oku').unavailable).toEqual([]);
    expect(understandRequest('Son maillerimi oku',{availableTools:[]}).unavailable).toEqual(['email']);
  });
  it('treats a Turkish negative verb as keeping the decision, not breaking it',()=>{
    expect(understandRequest('Planı yükseltelim',{decisions}).conflicts).toEqual(['free-only']);
    expect(understandRequest('Planı yükseltmeden çöz',{decisions}).conflicts).toEqual([]);
  });
  it('never invents a reference or an inherited intent without an earlier turn',()=>{
    const r=understandRequest('devam et');
    expect(r.references).toBe(false);expect(r.inherited).toBe(false);
  });
  it('reads typos, glued question particles, spoken endings and English words without rewriting correct text',()=>{
    expect(understandRequest('yarn istanbulda yamur yaicakmi').primary).toBe('weather');
    expect(understandRequest('Son emailleri check eder misin').primary).toBe('email');
    expect(understandRequest('şu maillere bi göz atsana').primary).toBe('email');
    expect(understandRequest('bulduklarını bölümlere ayırıp rapor hazırla').signals).not.toContain('typo');
  });
  it('marks an unsure reading so the turn keeps every tool and the full round budget',()=>{
    const unsure=understandRequest('Ekranı okuyamıyorum, çok karanlık');
    if(unsure.primary==='chat'||unsure.primary==='question'){expect(unsure.uncertain).toBe(true);expect(needsTools(unsure)).toBe(true);expect(modeRoundBudget(unsure,14)).toBe(14);}
    const sure=understandRequest('Merhaba');expect(sure.uncertain).toBe(false);expect(needsTools(sure)).toBe(false);
  });
  it('asks back when a pointer word has nothing earlier to point at',()=>{
    expect(understandRequest('şunu araştır').clarify).toBe(true);
    expect(understandRequest('şunu araştır',{history:['Ankara\'daki müzeler']}).clarify).toBe(false);
  });
  it('keeps separate Turkish requests on different lines, including Windows line endings',()=>{
    for(const separator of ['\n','\r\n','\n\n']){
      const result=understandRequest(['Yarın hava nasıl?','Gelen kutumu kontrol et.','Bana bir logo tasarla.'].join(separator));
      expect(result.intents).toEqual(['weather','email','image']);
      expect(result.mode).toBe('multi_step');
      expect(needsTools(result)).toBe(true);
      expect(modeRoundBudget(result,14)).toBe(14);
    }
  });
  it('keeps a greeting on the fast path and a long chat message off it',()=>{
    expect(understandRequest('Merhaba').mode).toBe('fast');
    expect(understandRequest('Bugün çok yoğun bir gündü, akşam biraz dinlenip yarın yeniden başlayacağım').mode).toBe('standard');
  });
});

describe('request understanding in the observability summary',()=>{
  it('counts work modes and how often a turn had several asks, a reference or a missing detail',async()=>{
    const {createTelemetry}=await import('./telemetry.ts');const {openHafizeDb}=await import('./hafize-db.ts');
    const telemetry=createTelemetry({db:openHafizeDb(':memory:')});
    const turn=(mode:string,count:number,references:boolean,clarify:boolean)=>telemetry.startSpan('agent.turn',{traceId:'t',attributes:{}}).end('ok',{'intent.name':'research','intent.confidence':0.7,'intent.agreement':'agree','intent.mode':mode,'intent.count':count,'intent.references':references,'intent.clarify':clarify});
    turn('multi_step',2,false,false);turn('fast',1,false,false);turn('multi_step',3,true,false);turn('standard',1,false,true);
    expect(telemetry.summary().requestUnderstanding).toEqual({turns:4,multiIntent:2,references:1,clarify:1,missingTools:0,uncertain:0,modes:[{mode:'multi_step',count:2},{mode:'fast',count:1},{mode:'standard',count:1}],missingByIntent:[]});
  });
  it('counts turns whose needed tool was missing, and verified apart from merely executed tool calls',async()=>{
    const {createTelemetry}=await import('./telemetry.ts');const {openHafizeDb}=await import('./hafize-db.ts');
    const telemetry=createTelemetry({db:openHafizeDb(':memory:')});
    const turn=(missing:string)=>telemetry.startSpan('agent.turn',{traceId:'t',attributes:{}}).end('ok',{'intent.name':'email','intent.mode':'standard','intent.count':1,'intent.missing_tools':missing});
    turn('email');turn('email,weather');turn('');
    const tool=(status:'ok'|'error',stage?:string)=>telemetry.startSpan('tool.call',{traceId:'t',attributes:{'tool.name':'memory_save'}}).end(status,stage?{'tool.stage':stage}:{});
    tool('ok','executed');tool('ok','verified');tool('error');
    const summary=telemetry.summary();
    expect(summary.requestUnderstanding.missingTools).toBe(2);
    expect(summary.requestUnderstanding.missingByIntent).toEqual([{intent:'email',count:2},{intent:'weather',count:1}]);
    expect(summary.tools.find(row=>row.name==='memory_save')).toMatchObject({ok:2,verified:1,error:1});
  });
});

describe('which turns need the tool list',()=>{
  it('leaves tools out only for a confident greeting or thanks with nothing earlier to lean on',()=>{
    for(const text of ['Merhaba','Merhaba, nasılsın?','Teşekkürler','slm nbr','İyi geceler'])expect(needsTools(understandRequest(text)),text).toBe(false);
  });
  it('keeps tools for every request, unsure reading, preference or follow-up',()=>{
    for(const text of ['Merhaba, yarın hava nasıl','Selam, bana kedi resmi çiz','şunu aç','','Bugün çok yoğun bir gündü, akşam biraz dinlenip yarın yeniden başlayacağım','Bundan sonra hep kısa yaz'])expect(needsTools(understandRequest(text)),text).toBe(true);
    expect(needsTools(understandRequest('Harika, bir daha dene',{history:['Hafize reposundaki testleri çalıştır']}))).toBe(true);
  });
});

describe('modeRoundBudget', () => {
  it('gives short chat and single lookups a small tool budget and keeps the ceiling for long work', () => {
    expect(modeRoundBudget(understandRequest('Merhaba'), 200)).toBe(3);
    expect(modeRoundBudget(understandRequest('Yarın Ankara için hava durumunu söyler misin'), 200)).toBe(8);
    expect(modeRoundBudget(understandRequest('Türkiye yenilenebilir enerji piyasası hakkında kaynaklı, detaylı ve kapsamlı bir araştırma raporu hazırla'), 200)).toBe(200);
    expect(modeRoundBudget(understandRequest('Hafize reposunda giriş sayfasındaki hatayı düzelt'), 200)).toBe(200);
    expect(modeRoundBudget(understandRequest('Harika, bir daha dene', { history: ['Hafize reposundaki testleri çalıştır'] }), 200)).toBe(200);
    expect(modeRoundBudget(understandRequest('Yarın Ankara için hava durumunu söyler misin'), 5)).toBe(5);
  });
});

describe('pipeline fixes from the second development round (20 Dec 2026)',()=>{
  it('keeps a forecast question a forecast, a chat line a chat line and a study tip a question',()=>{
    expect(understandRequest('bu haftaki hava tahmini nedir').primary).toBe('weather');
    expect(understandRequest('Yağmur nasıl oluşur').primary).toBe('question');
    expect(understandRequest('biraz dertleşelim mi').primary).toBe('chat');
    expect(understandRequest('nasıl daha iyi not alırım').primary).toBe('question');
  });
});
