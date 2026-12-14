// A proposal is only a draft. It never makes a network mutation before the user's click.
type WatchOffer={condition:string;urls:string[]};
type WatchView={id:string;condition:string;urls:string[];enabled:boolean;createdAt:string;expiresAt:string;lastCheckedAt:string|null;checks:number;status?:string;nextCheckAt?:string;lastError?:string|null};
const API='/api/task-results/watches';
const authFetch=(path:string,init?:RequestInit)=>((globalThis as typeof globalThis & {HafizeAuth?:{fetch:typeof fetch}}).HafizeAuth?.fetch??globalThis.fetch.bind(globalThis))(path,init);
const pending=/\b(bakım|henüz|bekleniyor|beklemede|duyurulmadı|açıklanmadı|yeniden açıl|yeniden aktif|tekrar açıl|when available|under maintenance|pending|not yet)\b/iu;
const future=/\b(açıldığında|açılırsa|aktif olduğunda|yayınlandığında|duyurulduğunda|erişim sağlandığında|başladığında|sonuçlandığında|onaylandığında|gelişme olduğunda|haber ver|takip edebilirim|kontrol edebilirim)\b/iu;
export function proposeWatch(user:string,answer:string):WatchOffer|null{
  if(!user.trim()||!answer.trim()||!pending.test(answer)||!future.test(answer))return null;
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
  const context=user.replace(/https?:\/\/\S+/gu,'').replace(/\s+/gu,' ').trim().slice(0,320);
  return {condition:(phrase+(context?' · İlgili istek: '+context:'')).slice(0,850),urls};
}
const make=<K extends keyof HTMLElementTagNameMap>(doc:Document,tag:K,text='')=>{const node=doc.createElement(tag);node.textContent=text;return node;};
function button(doc:Document,label:string){const b=make(doc,'button',label);b.type='button';b.className='message-action';return b;}
async function readJson(response:Response){try{return await response.json();}catch{return null;}}
export function mountProactiveOffer(article:HTMLElement,offer:WatchOffer){
  if(article.querySelector('.hafize-proactive-offer'))return;
  const doc=article.ownerDocument,card=make(doc,'section');card.className='hafize-proactive-offer';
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
      const response=await authFetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({condition:condition.value.trim(),urls:sources.value.split(/\r?\n/u).map(s=>s.trim()).filter(Boolean)})});
      const data=await readJson(response);const watch=data?.watch as WatchView|undefined;
      if(!response.ok||typeof watch?.id!=='string')throw Error('WATCH_CREATE_FAILED');
      status.textContent=watch.enabled?'Takip kaydedildi. Kaynak kontrolünü görev motoru gerçekleştirecek.':'Bu takip zaten sona ermiş. Ayarlardan kaldırıp yeniden oluşturabilirsin.';
      create.textContent=watch.enabled?'Takip etkin':'Takip sona erdi';
      const stop=button(doc,'Takibi kaldır');
      stop.addEventListener('click',async()=>{stop.disabled=true;try{const r=await authFetch(API+'/'+encodeURIComponent(watch.id),{method:'DELETE'});if(!r.ok)throw Error();status.textContent='Takip kaldırıldı.';stop.remove();create.disabled=false;create.textContent='Gelişme olduğunda haber ver';condition.disabled=false;sources.disabled=false;doc.dispatchEvent(new Event('hafize:watches-changed'));}catch{stop.disabled=false;status.textContent='Takip kaldırılamadı; tekrar dene.';}});
      card.append(stop);doc.dispatchEvent(new Event('hafize:watches-changed'));
    }catch{status.textContent='Takip kaydı doğrulanamadı. Oturumu, adresleri ve görev motorunu kontrol edip tekrar dene.';create.disabled=false;condition.disabled=false;sources.disabled=false;}
  });
  article.append(card);
}
export function mountWatchManager(host:HTMLElement,doc:Document=host.ownerDocument,api=authFetch){
  const section=make(doc,'section');section.className='hafize-watch-manager';
  const list=make(doc,'div'),status=make(doc,'p');status.setAttribute('role','status');
  const refresh=button(doc,'Takipleri yenile');section.append(make(doc,'h3','Koşula bağlı takipler'),make(doc,'p','Hafize’nin kullanıcı onayıyla oluşturduğu, herkese açık kaynakları izleyen görevler.'),refresh,status,list);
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
        const state=watch.enabled?'Etkin':watch.status==='matched'?'Kaynak kanıtı bulundu':'Sona erdi';
        item.append(make(doc,'strong',watch.condition),make(doc,'p',state+' · '+watch.checks+' kontrol · '+(watch.lastCheckedAt?new Date(watch.lastCheckedAt).toLocaleString('tr-TR'):'Henüz kontrol edilmedi')),make(doc,'p',watch.urls.join(' · ')));
        if(watch.lastError)item.append(make(doc,'small','Son kontrol tamamlanamadı; sonraki kontrolde tekrar denenecek.'));
        const stop=button(doc,'Takibi kaldır');stop.addEventListener('click',async()=>{stop.disabled=true;try{const response=await api(API+'/'+encodeURIComponent(watch.id),{method:'DELETE'});if(!response.ok)throw Error();await load();}catch{status.textContent='Takip kaldırılamadı.';stop.disabled=false;}});item.append(stop);list.append(item);
      }
    }catch{if(ticket===request)status.textContent='Takip kayıtları şu anda alınamadı.';}finally{if(ticket===request)refresh.disabled=false;}
  }
  refresh.addEventListener('click',()=>void load());doc.addEventListener?.('hafize:watches-changed',()=>{if(section.isConnected)void load();});host.append(section);void load();
}
