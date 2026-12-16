// A proposal is only a draft. It never makes a network mutation before the user's click.
type WatchOffer={condition:string;urls:string[]};
type WatchView={id:string;condition:string;urls:string[];enabled:boolean;createdAt:string;expiresAt:string;lastCheckedAt:string|null;checks:number;status?:string;nextCheckAt?:string;lastError?:string|null};
const API='/api/task-results/watches';
const authFetch=(path:string,init?:RequestInit)=>((globalThis as typeof globalThis & {HafizeAuth?:{fetch:typeof fetch}}).HafizeAuth?.fetch??globalThis.fetch.bind(globalThis))(path,init);
const pending=/(?:bakım|henüz|bekleniyor|beklemede|duyurulmadı|açıklanmadı|doğrulanmadı|doğrulanamadı|yeniden açıl|yeniden aktif|tekrar açıl|stokta yok|satışa çıkmadı|erişime kapalı|erişim sağlanamadı|belli değil|when available|under maintenance|pending|not yet)/iu;
const future=/(?:açıldığında|açılırsa|aktif olduğunda|yayınlandığında|yayımlandığında|duyurulduğunda|erişim sağlandığında|başladığında|sonuçlandığında|onaylandığında|doğrulandığında|stoğa girdiğinde|satışa çıktığında|gelişme olduğunda|haber ver|bildirebilirim|takip edebilirim|kontrol edebilirim)/iu;
const sensitive=/(?:parola|şifre|api\s*key\s*[:=]|access\s*token\s*[:=]|özel\s*hesap|kişinin\s*konumu|telefon\s*numarası|sağlık\s*kaydı|tıbbi\s*dosya)/iu;
const noOffer=/(?:takip etme|haber verme|bildirim gönderme|görev oluşturma)\s*[.!?]?\s*$/iu;
export function proposeWatch(user:string,answer:string):WatchOffer|null{
  if(!user.trim()||!answer.trim()||!pending.test(answer)||!future.test(answer)||sensitive.test(user)||noOffer.test(user))return null;
  const urls:string[]=[];
  for(const text of [answer,user]){
    for(const m of text.matchAll(/https:\/\/[^\s<>"'\x60\]\)]+/giu)){
      try{
        const u=new URL(m[0].replace(/[.,;:!?]+$/u,''));
        if(u.username||u.password||u.port||!u.hostname.includes('.')||/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(u.hostname))continue;
        u.search='';u.hash='';
        if(!urls.includes(u.href))urls.push(u.href);
      }catch{}
      if(urls.length===2)break;
    }
    if(urls.length===2)break;
  }
  if(!urls.length)return null;
  const lines=answer.split(/[\n.!?]+/u).map(s=>s.replace(/[*#]/g,'').trim()).filter(s=>s.length>=12&&s.length<=260);
  const phrase=lines.find(s=>future.test(s)&&/haber ver|bildir|kontrol/iu.test(s))??lines.find(s=>future.test(s));
  if(!phrase)return null;
  // Only the proposed condition is sent to the watch store. Never copy the user's full message into background storage.
  if(sensitive.test(phrase))return null;
  return {condition:phrase.slice(0,850),urls};
}
const make=<K extends keyof HTMLElementTagNameMap>(doc:Document,tag:K,text='')=>{const node=doc.createElement(tag);node.textContent=text;return node;};
function button(doc:Document,label:string){const b=make(doc,'button',label);b.type='button';b.className='message-action';return b;}
async function readJson(response:Response){try{return await response.json();}catch{return null;}}
export function mountProactiveOffer(article:HTMLElement,offer:WatchOffer,doc:Document=article.ownerDocument,api=authFetch){
  if(article.querySelector('.hafize-proactive-offer'))return;
  const card=make(doc,'section');card.className='hafize-proactive-offer';
  const title=make(doc,'strong','Bunu senin yerine takip edebilirim');
  const details=make(doc,'details'),summary=make(doc,'summary','Takip koşulu ve kaynakları');
  const condition=make(doc,'textarea');condition.value=offer.condition;condition.maxLength=900;condition.rows=3;condition.setAttribute('aria-label','Bildirim koşulu');
  const sources=make(doc,'textarea');sources.value=offer.urls.join('\n');sources.rows=2;sources.setAttribute('aria-label','Takip edilecek HTTPS kaynakları, her satıra bir adres');
  details.append(summary,make(doc,'p','Koşulu ve en fazla iki güvenilir, herkese açık kaynak adresini doğrula veya düzenle.'),condition,sources);
  // Show exactly what is approved; full controls remain available without opening a modal.
  const preview=make(doc,'p',offer.condition),sourceText=make(doc,'p',offer.urls.join(' · '));sourceText.className='hafize-watch-sources';
  condition.addEventListener('input',()=>{preview.textContent=condition.value;});
  sources.addEventListener('input',()=>{sourceText.textContent=sources.value.replace(/\n/g,' · ');});
  const meta=make(doc,'small','Saatte bir · 7 gün · Kaynaktan olumlu kanıt bulununca tek sonuç · Ücretli işlem yok');
  const create=button(doc,'Gelişme olduğunda haber ver'),status=make(doc,'p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  card.append(title,preview,sourceText,meta,details,create,status);
  create.addEventListener('click',async()=>{
    create.disabled=true;condition.disabled=true;sources.disabled=true;status.textContent='Takip kaydediliyor…';
    try{
      const response=await api(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({condition:condition.value.trim(),urls:sources.value.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)})});
      const data=await readJson(response);const watch=data?.watch as WatchView|undefined;
      if(!response.ok||typeof watch?.id!=='string')throw Error(typeof data?.error==='string'?data.error:'WATCH_CREATE_FAILED');
      status.textContent=watch.enabled?'Takip kaydedildi. Kaynak kontrolünü görev motoru gerçekleştirecek.':'Bu takip zaten sona ermiş. Ayarlardan kaldırıp yeniden oluşturabilirsin.';
      create.textContent=watch.enabled?'Takip etkin':'Takip sona erdi';
      const stop=button(doc,'Takibi kaldır');
      stop.addEventListener('click',async()=>{stop.disabled=true;try{const r=await api(API+'/'+encodeURIComponent(watch.id),{method:'DELETE'});if(!r.ok)throw Error();status.textContent='Takip kaldırıldı.';stop.remove();create.disabled=false;create.textContent='Gelişme olduğunda haber ver';condition.disabled=false;sources.disabled=false;doc.dispatchEvent(new Event('hafize:watches-changed'));}catch{stop.disabled=false;status.textContent='Takip kaldırılamadı; tekrar dene.';}});
      card.append(stop);doc.dispatchEvent(new Event('hafize:watches-changed'));
    }catch(error){const code=error instanceof Error?error.message:'';status.textContent=code==='WATCH_LIMIT_REACHED'?'Takip sınırına ulaştın. Eski takiplerden birini kaldır.':code.startsWith('INVALID_WATCH')?'Koşul en az 12 karakter ve en fazla iki geçerli herkese açık HTTPS adresi içermeli.':code==='WATCH_STORAGE_UNAVAILABLE'?'Bulut kaydı geçici olarak kullanılamıyor. Görev oluşturulduğu doğrulanmadı; tekrar dene.':'Takip kaydı doğrulanamadı. Oturumu, adresleri ve görev motorunu kontrol edip tekrar dene.';create.disabled=false;condition.disabled=false;sources.disabled=false;}
  });
  article.append(card);
}
// Pause/resume and edit for an active watch. Each button sends one request; the list then reloads
// from the server, so what the user sees is the stored state, never an optimistic guess.
function watchControls(doc:Document,watch:WatchView,api:typeof authFetch,reload:()=>Promise<void>,status:HTMLElement):HTMLElement[]{
  const path=API+'/'+encodeURIComponent(watch.id);
  const send=async(body:unknown,failure:string)=>{
    const response=await api(path,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data=await readJson(response);
    if(!response.ok){const code=typeof data?.error==='string'?data.error:'';status.textContent=code==='WATCH_DUPLICATE'?'Aynı koşulla etkin bir takip zaten var.':code==='WATCH_NOT_ACTIVE'?'Bu takip artık etkin değil.':code.startsWith('INVALID_WATCH')?'Koşul en az 12 karakter, kaynaklar en fazla iki herkese açık HTTPS adresi olmalı.':failure;return false;}
    await reload();return true;
  };
  const paused=watch.status==='paused';
  const toggle=button(doc,paused?'Takibi sürdür':'Takibi duraklat');
  toggle.addEventListener('click',async()=>{toggle.disabled=true;if(!await send({paused:!paused},'Takip güncellenemedi.'))toggle.disabled=false;});
  const edit=button(doc,'Koşulu düzenle'),form=make(doc,'div');form.hidden=true;
  const condition=make(doc,'textarea');condition.value=watch.condition;condition.maxLength=900;condition.rows=3;condition.setAttribute('aria-label','Bildirim koşulu');
  const sources=make(doc,'textarea');sources.value=watch.urls.join('\n');sources.rows=2;sources.setAttribute('aria-label','Takip edilecek HTTPS kaynakları, her satıra bir adres');
  const save=button(doc,'Değişikliği kaydet');
  form.append(make(doc,'small','Kaydedince kontrol geçmişi sıfırlanır; bitiş tarihi değişmez.'),condition,sources,save);
  edit.addEventListener('click',()=>{form.hidden=!form.hidden;});
  save.addEventListener('click',async()=>{save.disabled=true;if(!await send({condition:condition.value.trim(),urls:sources.value.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)},'Takip düzenlenemedi.'))save.disabled=false;});
  return [toggle,edit,form];
}
export function mountWatchManager(host:HTMLElement,doc:Document=host.ownerDocument,api=authFetch){
  const section=make(doc,'section');section.className='hafize-watch-manager';
  const list=make(doc,'div'),status=make(doc,'p');status.setAttribute('role','status');
  const refresh=button(doc,'Takipleri yenile');section.append(make(doc,'h3','Koşula bağlı takipler'),make(doc,'p','Hafize’nin kullanıcı onayıyla oluşturduğu, herkese açık kaynakları izleyen görevler.'),refresh,status,list);
  const manual=button(doc,'Yeni koşullu takip oluştur'),manualHost=make(doc,'div');
  manual.addEventListener('click',()=>{if(manualHost.querySelector('.hafize-proactive-offer'))return;mountProactiveOffer(manualHost,{condition:'',urls:[]},doc,api);const details=manualHost.querySelector('details');if(details)details.open=true;manualHost.querySelector('textarea')?.focus();});
  section.append(manual,manualHost);
  let request=0;
  async function load(){
    const ticket=++request;refresh.disabled=true;
    try{
      const r=await api(API,{cache:'no-store'});const data=await readJson(r);
      if(!r.ok||!Array.isArray(data?.watches))throw Error();
      if(ticket!==request)return;
      list.replaceChildren();status.textContent=(data.backend==='upstash'?'Şifreli bulut kaydı. ':data.backend==='sqlite'?'Yerel geliştirme kaydı. ':'')+(data.watches.length?'':'Henüz takip oluşturulmadı.');
      for(const watch of data.watches as WatchView[]){
        const item=make(doc,'article');item.className='task-result';
        const state=watch.enabled?'Etkin':watch.status==='paused'?'Duraklatıldı (kontrol edilmiyor)':watch.status==='matched'?'Kaynak kanıtı bulundu':'Sona erdi';
        if(watch.enabled&&watch.nextCheckAt)item.append(make(doc,'small','Sonraki hedef kontrol: '+new Date(watch.nextCheckAt).toLocaleString('tr-TR')));
        item.append(make(doc,'strong',watch.condition),make(doc,'p',state+' · '+watch.checks+' kontrol · '+(watch.lastCheckedAt?new Date(watch.lastCheckedAt).toLocaleString('tr-TR'):'Henüz kontrol edilmedi')),make(doc,'p',watch.urls.join(' · ')));
        if(watch.lastError){const reasons:Record<string,string>={WATCH_SOURCE_UNAVAILABLE:'Kaynaklardan en az biri okunamadı.',WATCH_EVIDENCE_INVALID:'Olumlu iddia kaynak alıntısıyla doğrulanamadı.',WATCH_VERDICT_INVALID:'Modelin değerlendirme biçimi geçersiz.',WATCH_INTERRUPTED:'Kontrol kesildi.'};item.append(make(doc,'small',((Object.hasOwn(reasons,watch.lastError)?reasons[watch.lastError]:'Kaynak veya model kontrolü tamamlanamadı.'))+(watch.enabled?' Sonraki kontrolde tekrar denenecek.':'')));}
        if(watch.enabled||watch.status==='paused')item.append(...watchControls(doc,watch,api,load,status));
        const stop=button(doc,'Takibi kaldır');stop.addEventListener('click',async()=>{stop.disabled=true;try{const response=await api(API+'/'+encodeURIComponent(watch.id),{method:'DELETE'});if(!response.ok)throw Error();await load();}catch{status.textContent='Takip kaldırılamadı.';stop.disabled=false;}});item.append(stop);list.append(item);
      }
    }catch{if(ticket===request)status.textContent='Takip kayıtları şu anda alınamadı.';}finally{if(ticket===request)refresh.disabled=false;}
  }
  refresh.addEventListener('click',()=>void load());doc.addEventListener?.('hafize:watches-changed',()=>{if(section.isConnected)void load();});host.append(section);void load();
}
