import type {SharedView,SharedElement,PageTable,PageOffer} from './local-browser-client.ts';

// Hafize's side of the shared live tab when the model decides. Each round:
// read the page → ask the model for one browser_step → check it against what
// was read → run it through the worker (which checks control, generation and
// revision again) → keep the worker's fresh reading for the next round.
// A send always waits for the owner's yes; a taken control aborts the round.
export const MAX_AGENT_STEPS=8;
export const MAX_WEB_AGENT_STEPS=20;
export type StepChange={name:string;from:string;to:string};
export type StepHistory={action:string;result:string};
export type StepDecision=
  |{kind:'type';ref:string;text:string;why:string}
  |{kind:'select';ref:string;option:string;why:string}
  |{kind:'click';ref:string;why:string}
  |{kind:'submit';ref:string;why:string}
  |{kind:'navigate';url:string;why:string}
  |{kind:'scroll';direction:'down'|'up';why:string}
  |{kind:'back';why:string}
  |{kind:'newtab';url:string;why:string}
  |{kind:'tab';index:number;why:string}
  |{kind:'closetab';index:number;why:string}
  |{kind:'done'|'ask'|'fail';message:string;why:string;code?:string};
export type ModelPage={title:string;headings:string[];elements:ModelElement[];url?:string;text?:string;scroll?:{y:number;max:number};tabs?:{title:string;url:string;active:boolean}[];tables?:PageTable[];offers?:PageOffer[]};
export type StepRequest={goal:string;step:number;web?:boolean;page:ModelPage;changes:StepChange[];history:StepHistory[]};
export type StepResponse={decision:StepDecision;modelMs:number;model:string;step:number};
type ModelElement={ref:string;role:string;name:string;disabled?:boolean;value?:string;options?:string[];checked?:boolean;submits?:boolean};
export type AgentLogEntry={step:number;decision:StepDecision;modelMs:number;roundMs:number;result:string};
/** A page Hafize read during a web task, with the wall-clock time it was read. */
export type SeenPage={url:string;title:string;text:string;at:number};
export type AgentSource={url:string;title:string;at:number};
export type AgentOutcome={outcome:'done'|'ask'|'fail'|'limit'|'private'|'denied';message:string;sources?:AgentSource[];caution?:string};
export type AgentState={goal:string;steps:number;history:StepHistory[];last?:SharedView;web?:boolean;seen?:SeenPage[]};
export type AgentAction={kind:'type';ref:string;text:string}|{kind:'select';ref:string;option:string}|{kind:'click';ref:string}|{kind:'submit';ref:string;approval:null}|{kind:'navigate';url:string}|{kind:'scroll';direction:'down'|'up'}|{kind:'back'}|{kind:'newtab';url:string}|{kind:'tab'|'closetab';index:number};
export type AgentDeps={
  observe():Promise<SharedView>;
  act(action:AgentAction):Promise<SharedView>;
  /** Shows the owner the exact send and, on yes, runs it once. null when the owner said no. */
  approve(view:SharedView,ref:string):Promise<SharedView|null>;
  decide(request:StepRequest,signal:AbortSignal):Promise<StepResponse>;
  state(kind:'reading'|'deciding'|'acting'|'approval'):void;
  log(entry:AgentLogEntry):void;
  signal:AbortSignal;
  now?:()=>number;
  /** Wall clock for the time a page was read (defaults to Date.now). */
  clock?:()=>number;
};
const ROLES=new Set(['textbox','searchbox','combobox','listbox','button','link','checkbox','radio','tab']);
export const PRIVATE_MESSAGE='Bu sayfa parola, kod, kart veya kimlik bilgisi istiyor. Bu adımı kendin tamamla; Hafize bu alanlara yazmaz ve sayfayı modele göndermez.';

/** What the model may see: roles, names and values of ordinary fields. Never a sensitive page. */
export function pageForModel(view:SharedView,web=false):ModelPage{
  if(view.sensitive||view.elements.some(e=>e.sensitive))throw Object.assign(Error('BROWSER_PRIVATE_INPUT_REQUIRED'),{code:'BROWSER_PRIVATE_INPUT_REQUIRED'});
  const elements=view.elements.filter(e=>ROLES.has(e.role)).slice(0,60).map(e=>{
    const item:ModelElement={ref:e.ref,role:e.role,name:e.name.slice(0,120)};
    if(e.disabled)item.disabled=true;
    if(typeof e.value==='string')item.value=e.value.slice(0,200);
    if(e.options)item.options=e.options.slice(0,20).map(o=>o.slice(0,80));
    if(typeof e.checked==='boolean')item.checked=e.checked;
    if(e.submits)item.submits=true;
    return item;
  });
  const page:ModelPage={title:view.title.slice(0,200),headings:view.headings.slice(0,8).map(h=>h.slice(0,160)),elements};
  if(web){page.url=view.url;if(typeof view.text==='string')page.text=view.text.slice(0,1500);if(view.scroll)page.scroll={y:view.scroll.y,max:view.scroll.max};if(view.tabs?.length)page.tabs=view.tabs.map(t=>({title:t.title.slice(0,80),url:t.url,active:t.active}));if(view.tables?.length)page.tables=view.tables;if(view.offers?.length)page.offers=view.offers;}
  return page;
}
const shown=(e:SharedElement)=>typeof e.checked==='boolean'?(e.checked?'işaretli':'işaretsiz'):e.value??'';
/** Fields the owner changed while holding control, by their visible name. */
export function userChanges(before:SharedView|undefined,after:SharedView):StepChange[]{
  if(!before)return [];
  const out:StepChange[]=[];
  for(const e of after.elements){
    if(e.sensitive||!e.name)continue;
    const old=before.elements.find(x=>x.name===e.name&&x.role===e.role);
    if(old&&shown(old)!==shown(e))out.push({name:e.name.slice(0,120),from:shown(old).slice(0,200),to:shown(e).slice(0,200)});
    if(out.length>=8)break;
  }
  return out;
}
export function describe(decision:StepDecision,view:SharedView){
  const name='ref' in decision?view.elements.find(e=>e.ref===decision.ref)?.name||decision.ref:'';
  if(decision.kind==='type')return `Yaz · ${name} ← “${decision.text}”`;
  if(decision.kind==='select')return `Seç · ${name} ← ${decision.option}`;
  if(decision.kind==='click')return `Tıkla · ${name}`;
  if(decision.kind==='submit')return `Gönder · ${name} (onayınla)`;
  if(decision.kind==='navigate'){let host=decision.url;try{host=new URL(decision.url).hostname;}catch{}return `Git · ${host}`;}
  if(decision.kind==='scroll')return `Kaydır · ${decision.direction==='down'?'aşağı':'yukarı'}`;
  if(decision.kind==='back')return 'Geri git';
  if(decision.kind==='newtab'){let host=decision.url;try{host=new URL(decision.url).hostname;}catch{}return `Yeni sekme · ${host}`;}
  if(decision.kind==='tab')return `Sekmeye geç · ${decision.index+1}`;
  if(decision.kind==='closetab')return `Sekmeyi kapat · ${decision.index+1}`;
  return decision.kind==='done'?'Bitti':decision.kind==='ask'?'Soru':'Durdu';
}
// A web answer says where it was read and when. A price in the answer counts
// as seen only if the same amount appears in the text of a page Hafize read;
// otherwise the answer says plainly that it was not verified.
const MAX_SEEN=24;
export function rememberPage(state:AgentState,view:SharedView,at:number){
  if(!state.web||!/^https:\/\//.test(view.url))return;
  const seen=state.seen??=[];
  const last=seen[seen.length-1];
  // Table cells and the site's own offers count as read, so a price shown only there is verified too.
  const facts=[...(view.tables??[]).flatMap(t=>[t.caption,...t.headers,...t.rows.flat()]),...(view.offers??[]).map(o=>`${o.name} ${o.price} ${o.currency}`)].filter(Boolean).join(' ');
  const text=((view.text||'').slice(0,1500)+(facts?' '+facts:'')).slice(0,3200);
  if(last&&last.url===view.url&&last.text===text){last.at=at;last.title=view.title.slice(0,120);return;}
  seen.push({url:view.url,title:view.title.slice(0,120),text,at});
  if(seen.length>MAX_SEEN)seen.splice(0,seen.length-MAX_SEEN);
}
const MONEY=/(?:₺|\$|€|£)\s?\d[\d.,]*|\d[\d.,]*\s?(?:TL|TRY|₺|USD|EUR|GBP|\$|€|£|lira)(?![a-zçğıöşü])/gi;
const AVAILABILITY=/\b(?:stok|stokta|müsait|tükendi|satışta|boş oda|yer var|yer yok|kontenjan|mevcut değil)/i;
/** The amounts one written number could mean (1.299,90 in Turkish and 1,299.90 in English style). */
function amounts(raw:string):number[]{
  const t=raw.replace(/[^\d.,]/g,'').replace(/[.,]+$/,'');
  if(!t)return [];
  const tr=Number(t.replace(/\./g,'').replace(',','.')),en=Number(t.replace(/,/g,''));
  return [...new Set([tr,en])].filter(Number.isFinite);
}
const hostOf=(u:string)=>{try{return new URL(u).hostname.replace(/^www\./,'');}catch{return u;}};
const clockTime=(at:number)=>new Date(at).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'});
export function researchNote(message:string,seen:readonly SeenPage[]):{sources:AgentSource[];caution?:string}{
  const byUrl=new Map<string,AgentSource>();
  for(const p of seen){byUrl.delete(p.url);byUrl.set(p.url,{url:p.url,title:p.title,at:p.at});}
  const sources=[...byUrl.values()].slice(-6);
  const claims=[...message.matchAll(MONEY)].map(m=>m[0].trim());
  const pageAmounts=seen.map(p=>({p,values:new Set([...p.text.matchAll(/\d[\d.,]*/g)].flatMap(m=>amounts(m[0])))}));
  const unverified:string[]=[];let where:SeenPage|undefined;
  for(const c of claims){
    const vals=amounts(c);
    const hit=[...pageAmounts].reverse().find(x=>vals.some(v=>x.values.has(v)));
    if(hit)where??=hit.p;else unverified.push(c);
  }
  if(!sources.length)return claims.length||AVAILABILITY.test(message)?{sources,caution:'Bu fiyat veya stok bilgisi okunan bir sayfaya dayanmıyor; doğrulanmadı, kesin kabul etme.'}:{sources};
  if(unverified.length)return {sources,caution:`Okunan sayfalarda bulunamadı, doğrulanmadı: ${unverified.slice(0,3).join(', ')}. Bu tutarı kesin kabul etme.`};
  if(claims.length||AVAILABILITY.test(message)){
    const p=where??seen[seen.length-1]!;
    return {sources,caution:`Fiyat ve stok bilgisi ${clockTime(p.at)} itibarıyla ${hostOf(p.url)} sayfasında görüldü; değişebilir, işlem yapmadan önce sayfada kontrol et.`};
  }
  return {sources};
}
/** The answer as it goes into the chat: the result, the caution, then where and when it was read. */
export function formatOutcome(prefix:string,o:AgentOutcome):string{
  let text=prefix+o.message;
  if(o.caution)text+='\n\n'+o.caution;
  if(o.sources?.length)text+='\n\nKaynaklar:\n'+o.sources.map(s=>`- ${s.title||hostOf(s.url)} (${clockTime(s.at)}): ${s.url}`).join('\n');
  return text;
}
const code=(error:unknown)=>String((error as {code?:unknown})?.code||'');
const NAV_REFUSED=/^BROWSER_(?:NETWORK_[A-Z]+|NAVIGATION_FAILED|TARGET_NOT_ALLOWED|HISTORY_EMPTY|TAB_[A-Z]+)$/;
const MOVES=new Set(['navigate','scroll','back','newtab','tab','closetab']);

const ORDINAL:Readonly<Record<string,number>>=Object.freeze({birinci:1,ilk:1,ikinci:2,ucuncu:3});
/** Short spoken or typed moves ("biraz aşağı kaydır", "diğer sekmeye geç") run without a model call.
 * Only the owner's own words reach here, only on the public-web tab, and anything unclear goes to the model. */
export function quickMove(goal:string,view:Pick<SharedView,'tabs'>):Extract<StepDecision,{kind:'scroll'|'tab'}>|null{
  if(typeof goal!=='string'||goal.length>80)return null;
  const t=goal.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i').replace(/[.!?,;:…]+/g,' ').replace(/\s+/g,' ').trim()
    .replace(/^hafize /,'').replace(/^lutfen /,'').replace(/ lutfen$/,'');
  const scroll=/^(?:(?:biraz|azicik|bir tik|daha) )?(?:sayfayi |sayfada )?(asagi|asagiya|yukari|yukariya) (?:kaydir|in|cik)$/.exec(t);
  if(scroll){const down=scroll[1]!.startsWith('asagi');if(/ (?:in)$/.test(t)&&!down||/ cik$/.test(t)&&down)return null;return {kind:'scroll',direction:down?'down':'up',why:'kullanıcının kısa komutu'};}
  const tab=/^(diger|sonraki|onceki|birinci|ilk|ikinci|ucuncu|[1-3])\.? sekmeye (?:gec|don|geri don)$/.exec(t);
  const tabs=view.tabs??[];
  if(!tab||tabs.length<2)return null;
  const active=tabs.findIndex(x=>x.active);
  if(active<0)return null;
  const w=tab[1]!;let index:number;
  if(w==='diger'){if(tabs.length!==2)return null;index=1-active;}
  else if(w==='sonraki')index=(active+1)%tabs.length;
  else if(w==='onceki')index=(active-1+tabs.length)%tabs.length;
  else index=(/^\d$/.test(w)?Number(w):ORDINAL[w]!)-1;
  if(!(index>=0&&index<tabs.length)||index===active)return null;
  return {kind:'tab',index,why:'kullanıcının kısa komutu'};
}

/** Runs until the model says done/ask/fail, the owner says no, or the step budget ends. Throws on control loss. */
export async function runAgent(state:AgentState,deps:AgentDeps,changes:StepChange[]=[]):Promise<AgentOutcome>{
  const now=deps.now??(()=>performance.now());
  deps.state('reading');
  let view=await deps.observe();state.last=view;
  const clock=deps.clock??Date.now;
  const quick=state.web&&state.steps===0&&!changes.length?quickMove(state.goal,view):null;
  if(quick){
    deps.signal.throwIfAborted();
    const started=now();
    deps.state('acting');
    const label=describe(quick,view);
    try{
      view=await deps.act(quick.kind==='scroll'?{kind:'scroll',direction:quick.direction}:{kind:'tab',index:quick.index});state.last=view;
      state.steps++;
      const message=quick.kind==='scroll'?(view.changed?(quick.direction==='down'?'Aşağı kaydırdım.':'Yukarı kaydırdım.'):(quick.direction==='down'?'Sayfa daha aşağı inmiyor; sonundayız.':'Sayfa daha yukarı çıkmıyor; en üstteyiz.')):`${quick.index+1}. sekmeye geçtim: ${(view.title||view.url).slice(0,80)}`;
      state.history.push({action:label,result:message});
      deps.log({step:state.steps,decision:quick,modelMs:0,roundMs:Math.round(now()-started),result:message});
      return {outcome:'done',message};
    }catch(error){
      // A tab that closed or a page that moved under the step: nothing ran, so the model takes it from here.
      const c=code(error);
      if(!NAV_REFUSED.test(c)&&c!=='BROWSER_STALE_DOCUMENT')throw error;
      deps.state('reading');view=await deps.observe();state.last=view;
    }
  }
  for(;;){
    deps.signal.throwIfAborted();
    rememberPage(state,view,clock());
    const limit=state.web?MAX_WEB_AGENT_STEPS:MAX_AGENT_STEPS;
    if(state.steps>=limit)return {outcome:'limit',message:`Adım sınırına (${limit}) ulaşıldı; Hafize durdu. Sayfayı kontrol edip yeni bir istek verebilirsin.`};
    let page;
    try{page=pageForModel(view,state.web===true);}catch{return {outcome:'private',message:PRIVATE_MESSAGE};}
    deps.state('deciding');
    const started=now();
    const response=await deps.decide({goal:state.goal,step:state.steps,...(state.web?{web:true}:{}),page,changes,history:state.history.slice(-12)},deps.signal);
    deps.signal.throwIfAborted();
    state.steps++;
    const {decision}=response;
    const label=describe(decision,view);
    const finish=(result:string)=>deps.log({step:state.steps,decision,modelMs:response.modelMs,roundMs:Math.round(now()-started),result});
    if(decision.kind==='done'||decision.kind==='ask'||decision.kind==='fail'){
      finish(decision.message);
      if(decision.kind==='done'&&state.web)return {outcome:'done',message:decision.message,...researchNote(decision.message,state.seen??[])};
      return {outcome:decision.kind,message:decision.message};
    }
    if(MOVES.has(decision.kind)){
      if(!state.web){finish('genel web kapalı');return {outcome:'fail',message:'Bu sekmede başka sayfaya geçilemez.'};}
      deps.state('acting');
      const d=decision as Extract<StepDecision,{kind:'navigate'|'scroll'|'back'|'newtab'|'tab'|'closetab'}>;
      const action:AgentAction=d.kind==='navigate'||d.kind==='newtab'?{kind:d.kind,url:d.url}:d.kind==='scroll'?{kind:'scroll',direction:d.direction}:d.kind==='tab'||d.kind==='closetab'?{kind:d.kind,index:d.index}:{kind:'back'};
      const what=(d.kind==='navigate'||d.kind==='newtab'?d.kind+' '+d.url:label).slice(0,240);
      try{
        view=await deps.act(action);state.last=view;
        const result=(d.kind==='scroll'?(view.changed?'kaydırıldı':'sayfa kaymadı'):d.kind==='closetab'?'sekme kapatıldı, açık: '+(view.title||view.url):d.kind==='tab'?'sekmeye geçildi: '+(view.title||view.url):d.kind==='newtab'?'yeni sekmede açıldı: '+(view.title||view.url):'açıldı: '+(view.title||view.url)).slice(0,120);
        state.history.push({action:what,result});finish(result);
      }catch(error){
        const c=code(error);
        if(!NAV_REFUSED.test(c)&&c!=='BROWSER_STALE_DOCUMENT')throw error;
        const result=c==='BROWSER_NETWORK_BLOCKED'||c==='BROWSER_TARGET_NOT_ALLOWED'?'açılamadı: güvenlik engeli':c==='BROWSER_STALE_DOCUMENT'?'sayfa değişmişti, yapılmadı':c==='BROWSER_TAB_LIMIT'?'yapılmadı: sekme sınırı':c==='BROWSER_TAB_LAST'?'yapılmadı: son sekme':c==='BROWSER_TAB_MISSING'?'yapılmadı: sekme yok':'açılamadı: '+c.replace(/^BROWSER_/,'').toLowerCase();
        state.history.push({action:what,result});finish(result);
        deps.state('reading');view=await deps.observe();state.last=view;
      }
      continue;
    }
    // The server checked the step against this same page; check again before it runs.
    const ref=(decision as Extract<StepDecision,{ref:string}>).ref;
    const target=view.elements.find(e=>e.ref===ref);
    if(!target||target.sensitive){finish('öğe bulunamadı');return {outcome:'fail',message:'Model sayfada olmayan bir öğe seçti; Hafize durdu.'};}
    if((decision.kind==='type'||decision.kind==='select')&&changes.some(c=>c.name===target.name)){finish('kullanıcı alanı');return {outcome:'fail',message:`“${target.name}” alanını sen değiştirdin; Hafize onu değiştirmez.`};}
    deps.state(decision.kind==='submit'?'approval':'acting');
    let next:SharedView;
    try{
      if(decision.kind==='submit'){
        const asked=await deps.act({kind:'submit',ref,approval:null});
        if(asked.status!=='approval_required'||!asked.approval)throw Object.assign(Error('BROWSER_FRAME_INVALID'),{code:'BROWSER_FRAME_INVALID'});
        const done=await deps.approve(asked,ref);
        if(!done){state.history.push({action:label,result:'kullanıcı reddetti'});finish('reddedildi');return {outcome:'denied',message:'Gönderimi onaylamadın; Hafize göndermedi ve bekliyor.'};}
        next=done;
        const sent=next.status==='submitted';
        state.history.push({action:`submit ${target.name}`,result:sent?'gönderildi':'gönderilmedi'});
        finish(sent?'gönderildi':'gönderilmedi');
      }else{
        const action=decision.kind==='type'?{kind:'type' as const,ref,text:decision.text}:decision.kind==='select'?{kind:'select' as const,ref,option:decision.option}:{kind:'click' as const,ref};
        next=await deps.act(action);
        const result=(next.popup==='opened'?'site yeni sekme açtı: '+(next.title||next.url):next.popup==='limit'?'site yeni pencere açmak istedi; sekme sınırı dolu, açılmadı':next.popup==='refused'?'site bir pencere açmak istedi; açılmadı':next.changed?'sayfa değişti':'değişiklik görülmedi').slice(0,120);
        state.history.push({action:label,result});
        finish(result);
      }
    }catch(error){
      // The page moved under the step: nothing ran. Read it again and let the model decide anew.
      if(code(error)==='BROWSER_STALE_DOCUMENT'){state.history.push({action:label,result:'sayfa değişmişti, yapılmadı'});finish('yapılmadı: sayfa değişmişti');deps.state('reading');view=await deps.observe();state.last=view;continue;}
      throw error;
    }
    view=next;state.last=next;
  }
}
