// A one-time scheduled task offer under an answer. It is only a draft: nothing is stored until the
// user reads the exact task and time and presses the button. The schedule store, its lease, retry
// and history are the same ones the Görevler workspace uses.
export type ScheduleOffer={task:string;runAt:string;when:string};
const API='/api/schedules';
const authFetch=(path:string,init?:RequestInit)=>((globalThis as typeof globalThis & {HafizeAuth?:{fetch:typeof fetch}}).HafizeAuth?.fetch??globalThis.fetch.bind(globalThis))(path,init);
// Only work that reads, checks or reminds. Anything that sends, pays, deletes or publishes is left to
// an explicit request in the workspace, where the user sees the agent and its permissions.
const safeIntent=/(?:hatırlat|kontrol et|kontrol edip|özetle|araştır|incele|hazırla|listele|bak(?:ıp|ar mısın)?\b|haber ver)/iu;
const outward=/(?:gönder|yolla|satın al|sipariş|yayınla|yayımla|paylaş|merge|birleştir|deploy|canlıya al|e-?posta at|mesaj at|tweet|post at)|(?<!\p{L})(?:sil|öde|kaldır)(?:in|iniz|eyin|ebilir|ir|er)?(?!\p{L})/iu;
const sensitive=/(?:parola|şifre|api\s*key|token|kart numarası|iban|tc kimlik|sağlık kaydı|tıbbi)/iu;
const decline=/(?:görev oluşturma|zamanlama|planlama yapma|hatırlatma kurma)\s*[.!?]?\s*$/iu;
const dayTime=/(bugün|yarın)\s+(?:(sabah|öğleden sonra|öğle|akşam|gece)\s+)?(?:saat\s*)?(\d{1,2})(?:[:.](\d{2}))?\s*['’]?\s*(?:da|de|ta|te|den|dan|ten|tan)?\b/iu;
const relative=/(?<![\p{L}\d.,+\-])(\d{1,3})\s*(dakika|saat)\s+sonra(?!\p{L})/iu;
const multipleTimes=(text:string)=>[...text.matchAll(new RegExp(dayTime,'giu')),...text.matchAll(new RegExp(relative,'giu'))].length>1;
const unsafeEdit=(text:string)=>!safeIntent.test(text)||outward.test(text)||sensitive.test(text)||decline.test(text)||
  /(?<!\p{L})(?:satın|yatır|havale|transfer|yayına al|şifrem|silip|ödeyip|kaldırıp|iptal et|çalıştır|imzala)(?!\p{L})/iu.test(text);
const pad=(n:number)=>String(n).padStart(2,'0');
const local=(d:Date)=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function proposeSchedule(user:string,now:Date=new Date()):ScheduleOffer|null{
  const text=user.trim();
  if(!text||text.length>600||unsafeEdit(text)||multipleTimes(text))return null;
  let at:Date|null=null,phrase='';
  const d=dayTime.exec(text);
  if(d){
    let hour=Number(d[3]);const minute=d[4]?Number(d[4]):0;const part=(d[2]||'').toLocaleLowerCase('tr');
    const remainder=text.slice(d.index+d[0].length);
    if(hour>23||minute>59||/^\s*[:.]\d/u.test(remainder)||/^\s*(?:veya|ya da|ve|[-–])\s*\d{1,2}(?:[:.]\d{2})?\b/iu.test(remainder))return null;
    if(part==='gece' && hour===12)hour=0;
    else if((part==='akşam'||part==='öğleden sonra'||part==='öğle'||(part==='gece'&&hour>=9)) && hour>=1 && hour<12)hour+=12;
    else if(part==='gece'&&hour>=6&&hour<=8)return null;
    at=new Date(now);
    if(d[1]!.toLocaleLowerCase('tr')==='yarın')at.setDate(at.getDate()+1);
    at.setHours(hour,minute,0,0);
    if(at.getHours()!==hour||at.getMinutes()!==minute)return null;
    phrase=d[0];
  }else{
    const r=relative.exec(text);
    if(r){const n=Number(r[1]);const ms=r[2]!.toLocaleLowerCase('tr')==='saat'?n*3_600_000:n*60_000;if(n<1||ms>7*86_400_000)return null;at=new Date(Math.ceil((now.getTime()+ms)/60_000)*60_000);phrase=r[0];}
  }
  // Two minutes of slack: the user still has to read and press the button.
  if(!at||at.getTime()<now.getTime()+2*60_000||at.getTime()>now.getTime()+30*86_400_000)return null;
  const task=text.replace(phrase,' ').replace(/\s{2,}/g,' ').replace(/^[\s,.;:-]+|[\s,.;:-]+$/g,'').trim();
  if(task.length<6||task.length>500)return null;
  const cased=task.charAt(0).toLocaleUpperCase('tr')+task.slice(1);
  return {task:cased,runAt:at.toISOString(),when:local(at)};
}
const messages:Record<string,string>={
  AUTH_REQUIRED:'Oturum açılması gerekiyor. Görev oluşturulmadı.',
  SCHEDULE_CAPACITY_REACHED:'Görev kapasitesi dolu. Görev oluşturulmadı.',
  SCHEDULE_TASK_CREDENTIAL_NOT_ALLOWED:'Görev metninde kimlik bilgisi var; güvenlik için oluşturulmadı.',
  INVALID_AGENT:'Seçili ajan zamanlanmış görev için uygun değil. Görev oluşturulmadı.',
  INVALID_SCHEDULE:'Zaman geçersiz. Görev oluşturulmadı.',
  INVALID_SCHEDULE_COMMAND:'Görev metni geçersiz. Görev oluşturulmadı.'
};
/** Creates the schedule and reports only what the server confirmed. */
const uncertain = () => ({ok:false as const,uncertain:true as const,text:'Görevin kaydedilip kaydedilmediği doğrulanamadı. Yeniden planlamadan önce Görevler panelini kontrol et.'});
export async function submitScheduleOffer(api:typeof fetch,input:{agentId:string;task:string;runAt:string},now=Date.now()):Promise<{ok:true;id:string;text:string}|{ok:false;uncertain?:true;text:string}>{
  const task=input.task.trim();
  if(!input.agentId)return {ok:false,text:'Önce bir ajan seç. Görev oluşturulmadı.'};
  if(task.length<6)return {ok:false,text:'Görev metni çok kısa. Görev oluşturulmadı.'};
  if(task.length>2000||unsafeEdit(task))return {ok:false,text:'Bu görev önerisi yalnız okuma, inceleme ve hatırlatma için kullanılabilir.'};
  if(!Number.isFinite(Date.parse(input.runAt))||Date.parse(input.runAt)<=now)return {ok:false,text:'Çalıştırma zamanı gelecekte olmalı. Görev oluşturulmadı.'};
  try{
    const response=await api(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({agentId:input.agentId,task,runAt:input.runAt,maxAttempts:2})});
    let data:Record<string,unknown>|null=null;try{data=await response.json();}catch{}
    const schedule=data?.schedule as {scheduleId?:unknown;status?:unknown;agentId?:unknown;task?:unknown;runAt?:unknown}|undefined;
    if(response.ok && schedule && (
      (schedule.agentId!==undefined && schedule.agentId!==input.agentId) ||
      (schedule.task!==undefined && schedule.task!==task) ||
      (schedule.runAt!==undefined && (typeof schedule.runAt!=='string'||Date.parse(schedule.runAt)!==Date.parse(input.runAt)))
    ))return uncertain();
    if(response.ok&&typeof schedule?.scheduleId==='string'&&schedule.scheduleId.trim()&&data?.ok!==false&&schedule.status==='scheduled')return {ok:true,id:schedule.scheduleId,text:'Görev planlandı. Durumunu ve sonucunu Görevler panelinde görebilirsin.'};
    const code=typeof data?.error==='string'?data.error:typeof (data?.error as {code?:unknown})?.code==='string'?String((data!.error as {code:string}).code):typeof data?.code==='string'?data.code:'';
    return !response.ok && Object.hasOwn(messages,code) ? {ok:false,text:messages[code]!} : uncertain();
  }catch{return uncertain();}
}
const make=<K extends keyof HTMLElementTagNameMap>(doc:Document,tag:K,text='')=>{const node=doc.createElement(tag);node.textContent=text;return node;};
export function mountScheduleOffer(article:HTMLElement,offer:ScheduleOffer,doc:Document=article.ownerDocument,api=authFetch){
  if(article.querySelector('.hafize-proactive-offer'))return;
  const card=make(doc,'section');card.className='hafize-proactive-offer hafize-schedule-offer';
  const title=make(doc,'strong','Bunu zamanlanmış görev olarak kurabilirim');
  const task=make(doc,'textarea');task.value=offer.task;task.maxLength=2000;task.rows=2;task.setAttribute('aria-label','Görev metni');
  const when=make(doc,'input');when.type='datetime-local';when.value=offer.when.replace(' ','T');when.setAttribute('aria-label','Çalıştırma zamanı');
  const selection=doc.getElementById('agentSelect') as HTMLSelectElement|null;
  const agent=selection?.value??'';
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'cihaz saati';
  const meta=make(doc,'small','Tek sefer · '+zone+' · Ajan '+(selection?.selectedOptions?.[0]?.textContent||agent||'seçilmedi')+' · En fazla 2 deneme');
  const create=make(doc,'button','Görevi planla');create.type='button';create.className='message-action';
  const status=make(doc,'p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  card.append(title,task,when,meta,create,status);
  create.addEventListener('click',async()=>{
    if(create.disabled)return;
    if(!agent || agent!==(doc.getElementById('agentSelect') as HTMLSelectElement|null)?.value){
      status.textContent='Görev önerisinin ajanı değişti. Ajanı ve zamanı Görevler panelinde kontrol et.';return;
    }
    const parsed=new Date(when.value);
    if(!Number.isFinite(parsed.getTime())||local(parsed).replace(' ','T')!==when.value||
       (Intl.DateTimeFormat().resolvedOptions().timeZone||'cihaz saati')!==zone){
      status.textContent='Saat geçersiz veya saat dilimi değişti. Görev oluşturulmadı.';return;
    }
    create.disabled=true;task.disabled=true;when.disabled=true;status.textContent='Görev kaydediliyor…';
    const result=await submitScheduleOffer(api,{agentId:agent,task:task.value,runAt:Number.isFinite(parsed.getTime())?parsed.toISOString():''});
    status.textContent=result.text;
    if(result.ok || result.uncertain){
      create.textContent=result.ok?'Görev planlandı':'Kayıt doğrulanamadı';
      const open=make(doc,'button','Görevler panelini aç');open.type='button';open.className='message-action';
      open.addEventListener('click',()=>(globalThis as typeof globalThis&{ScheduledTasksWorkspace?:{open():void}}).ScheduledTasksWorkspace?.open());
      card.append(open);
    }else{create.disabled=false;task.disabled=false;when.disabled=false;}
  });
  article.append(card);
}
