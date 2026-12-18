import {describe,expect,it,vi} from 'vitest';
import {displayUrl,formatOutcome,rememberPage,researchNote,runAgent,stayDetailsQuestion,type AgentDeps,type AgentState,type StepResponse} from '../public/typed/browser-agent-driver.ts';
import type {SharedView} from '../public/typed/local-browser-client.ts';

// The owner's hotel request on fixed pages: Hafize asks for what a price depends on, reads two
// public pages in two tabs, and reports each price with the page and time it was seen. A price no
// page showed is marked "doğrulanamadı". Nothing is booked, paid, signed in or submitted.
const OWNER='Eskişehir’deki uygun otelleri araştır, iki seçeneği yan yana aç ve gördüğün fiyatları kaynağıyla karşılaştır.';
const at=Date.UTC(2026,11,18,11,5);
const frame={mode:'remote-interactive',id:'12345678-1234-1234-1234-123456789012',width:1100,height:800,seq:1,image:'/9j/AAAA',controller:'agent',generation:1,approval:null};
const A='https://otel-a.example.com/eskisehir?checkin=2026-12-27&checkout=2026-12-28&adults=2&sid=abc123';
const B='https://otel-b.example.org/oda?giris=27.12.2026&token=zzz#fiyat';
type Tab={title:string;url:string;active:boolean};
const view=(url:string,text:string,tabs:Tab[],extra:Partial<SharedView>={}):SharedView=>({...frame,url,status:'observed',changed:false,revision:'a'.repeat(24),title:url.includes('otel-a')?'Otel A Eskişehir':url.includes('otel-b')?'Otel B Eskişehir':'Yeni sekme',headings:[],elements:[],sensitive:false,text,scroll:{y:0,max:0},tabs,...extra} as SharedView);
const tabsAB=(active:0|1):Tab[]=>[{title:'Otel A Eskişehir',url:A,active:active===0},{title:'Otel B Eskişehir',url:B,active:active===1}];
const pageA=view(A,'Otel A · 27-28 Aralık · 2 yetişkin · Gecelik 2.450 TL (vergiler dahil)',[{title:'Otel A Eskişehir',url:A,active:true}]);
const pageB=view(B,'Otel B · Standart oda · 3.100 TL / gece',tabsAB(1));
function deps(decisions:StepResponse['decision'][],pages:SharedView[],first=view('hafize:yeni-sekme','',[])):AgentDeps&{requests:unknown[]}{
  const requests:unknown[]=[];
  return {requests,observe:vi.fn(async()=>first),act:vi.fn(async()=>pages.shift()!),approve:vi.fn(async()=>null),
    decide:vi.fn(async r=>{requests.push(r);return {decision:decisions.shift()!,modelMs:1,model:'betikli',step:r.step};}),state:()=>{},log:()=>{},signal:new AbortController().signal,clock:()=>at};
}

describe('the owner hotel request on fixed pages',()=>{
  it('asks for dates, people and currency before touching any page',async()=>{
    const d=deps([],[]);
    const result=await runAgent({goal:OWNER,steps:0,history:[],web:true},d);
    expect(result.outcome).toBe('ask');
    expect(result.message).toContain('giriş ve çıkış tarihleri, kişi sayısı ve para birimi');
    expect(d.observe).not.toHaveBeenCalled();expect(d.act).not.toHaveBeenCalled();expect(d.decide).not.toHaveBeenCalled();
    expect(stayDetailsQuestion(OWNER+' · Yanıtım: fark etmez')).toBeNull();
    expect(stayDetailsQuestion('27–28 Aralık için 2 yetişkin, TL olarak Eskişehir otel fiyatlarını karşılaştır')).toBeNull();
    expect(stayDetailsQuestion('27 Aralık için 2 kişilik otel fiyatlarını karşılaştır')).toMatch(/para birimi gerekiyor.*Bunu yazar mısın/);
    expect(stayDetailsQuestion('Google’ı aç')).toBeNull();
    expect(stayDetailsQuestion('Eskişehir otellerini araştır')).toBeNull();
  });
  it('after the answer opens two tabs, reports each price with page, date and time, and marks the unseen one',async()=>{
    const decisions:StepResponse['decision'][]=[
      {kind:'navigate',url:A,why:'Birinci kaynak.'},
      {kind:'newtab',url:B,why:'İkinci kaynak yan sekmede.'},
      {kind:'done',message:'Otel A 2.450 TL, Otel B 3.100 TL. Otel C 1.900 TL görünüyor.',why:'İki sayfa okundu.'}
    ] as StepResponse['decision'][];
    const d=deps(decisions,[pageA,pageB]);
    const state:AgentState={goal:OWNER+' · Yanıtım: 27–28 Aralık, 2 yetişkin, TL',steps:0,history:[],web:true};
    const result=await runAgent(state,d);
    expect(result.outcome).toBe('done');
    expect(result.caution).toContain('Fiyat karşılaştırması (yalnız okunan sayfalara göre):');
    expect(result.caution).toMatch(/- 2\.450 TL: otel-a\.example\.com sayfasında görüldü, \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/);
    expect(result.caution).toMatch(/- 3\.100 TL: otel-b\.example\.org sayfasında görüldü/);
    expect(result.caution).toContain('- 1.900 TL: doğrulanamadı (okunan sayfalarda yok)');
    expect(result.tabs?.map(t=>t.title)).toEqual(['Otel A Eskişehir','Otel B Eskişehir']);
    const text=formatOutcome('Tamamlandı: ',result);
    expect(text).toContain('Açık sekmeler:\n- 1. Otel A Eskişehir: https://otel-a.example.com/eskisehir?checkin=2026-12-27&checkout=2026-12-28&adults=2\n- 2. Otel B Eskişehir (önde): https://otel-b.example.org/oda?giris=27.12.2026');
    expect(text).toContain('Kaynaklar:');
    expect(text).not.toMatch(/sid=|token=|abc123|zzz|#fiyat/);
    expect(JSON.stringify(result)).not.toMatch(/abc123|zzz/);
  });
  it('does not compare amounts in different currencies as if they were one',()=>{
    const seen=[{url:'https://a.example.com/',title:'A',text:'120 EUR',at},{url:'https://b.example.com/',title:'B',text:'4.300 TL',at}];
    expect(researchNote('A 120 EUR, B 4.300 TL',seen).caution).toContain('Para birimleri farklı; çevrilmeden karşılaştırılmadı.');
  });
  it('continues from the last verified observation after the owner takes control and gives it back',async()=>{
    const state:AgentState={goal:OWNER+' · Yanıtım: 27–28 Aralık, 2 yetişkin, TL',steps:0,history:[],web:true};
    const lost=Object.assign(Error('BROWSER_CONTROL_CHANGED'),{code:'BROWSER_CONTROL_CHANGED'});
    const first=deps([{kind:'navigate',url:A,why:''},{kind:'newtab',url:B,why:''}] as StepResponse['decision'][],[pageA]);
    first.act=vi.fn().mockResolvedValueOnce(pageA).mockRejectedValueOnce(lost);
    await expect(runAgent(state,first)).rejects.toMatchObject({code:'BROWSER_CONTROL_CHANGED'});
    expect(state.seen?.map(p=>p.url)).toEqual([A]);
    // The owner opened Otel B themselves and handed back; Hafize starts from what it sees now.
    const second=deps([{kind:'done',message:'Otel A 2.450 TL, Otel B 3.100 TL.',why:''}] as StepResponse['decision'][],[],pageB);
    const result=await runAgent(state,second,[{name:'Sekme',from:'1',to:'2'}]);
    expect(second.act).not.toHaveBeenCalled();
    expect((second.requests[0] as {history:{action:string}[]}).history.map(h=>h.action)[0]).toMatch(/otel-a/);
    expect(result.caution).not.toContain('doğrulanamadı');
    expect(result.sources?.map(s=>s.url)).toEqual(['https://otel-a.example.com/eskisehir?checkin=2026-12-27&checkout=2026-12-28&adults=2','https://otel-b.example.org/oda?giris=27.12.2026']);
  });
  it('never keeps a page that asks for a password or card, and never repeats session parameters',()=>{
    const state:AgentState={goal:'x',steps:0,history:[],web:true};
    rememberPage(state,view('https://pay.example.com/odeme','Kart numarası',[],{sensitive:true}),at);
    rememberPage(state,view('https://login.example.com/','Giriş',[],{elements:[{ref:'e1',role:'textbox',name:'Parola',sensitive:true}]} as unknown as Partial<SharedView>),at);
    expect(state.seen??[]).toEqual([]);
    expect(displayUrl('https://u:p@x.example.com/a?checkin=2026-12-27&sessionId=1&auth_token=2&apiKey=3&adults=2&passengers=1#k')).toBe('https://x.example.com/a?checkin=2026-12-27&adults=2&passengers=1');
    expect(displayUrl('not a url')).toBe('');
  });
});
