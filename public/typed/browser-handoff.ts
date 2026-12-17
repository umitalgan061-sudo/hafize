import type {LocalBrowserClient} from './local-browser-client.ts';

export function showHandoff(doc:Document,stage:HTMLElement,client:LocalBrowserClient,ended:(message:string)=>void){
 const root=doc.createElement('section');
 root.className='hz-handoff';
 const status=doc.createElement('p');
 status.setAttribute('role','status');
 const image=doc.createElement('img');
 image.alt='Yerel Chromium · çevrimdışı şehir araması';
 const controls=doc.createElement('div');
 const city=doc.createElement('input');
 city.setAttribute('aria-label','Test şehri');
 city.maxLength=40;city.autocomplete='off';
 const filter=doc.createElement('select');
 filter.setAttribute('aria-label','Test filtresi');
 for(const name of ['Tümü','Otel']){
  const option=doc.createElement('option');option.textContent=name;filter.append(option);
 }
 let frame:Record<string,unknown>|undefined;
 let closed=false,busy=false,timer:number|undefined;
 const abort=new AbortController();
 function button(label:string,action:()=>void){
  const node=doc.createElement('button');node.type='button';node.textContent=label;
  node.addEventListener('click',action);return node;
 }
 function stop(message='Test durduruldu.'){
  if(closed)return;
  closed=true;abort.abort();doc.defaultView?.clearTimeout(timer);
  doc.removeEventListener('visibilitychange',hide);
  doc.defaultView?.removeEventListener('pagehide',hide);
  if(frame)void client.exercise('stop',frame,{},new AbortController().signal).catch(()=>{});
  image.removeAttribute('src');root.remove();ended(message);
 }
 function hide(){if(doc.hidden)stop('Test arka planda durduruldu.');}
 function render(){
  if(closed||!frame)return;
  const phase=frame.phase;
  const summary=String(frame.city)+' · '+String(frame.filter);
  status.textContent='Yerel Chromium · Çevrimdışı test · '+new Date().toLocaleTimeString('tr-TR')+' — '+
   (phase==='waiting'?'Kontrol Hafize’de. Ankara yazıldı, gönderilmedi.':
    phase==='manual'?'Kontrol sende. Şehri ve filtreyi düzenle.':
    phase==='approval'?summary+' için bir kez ara? Dışarıya veri gönderilmez.':
    'Sonuç başlığı doğrulandı · '+summary);
  image.src='data:image/jpeg;base64,'+String(frame.image);
  controls.replaceChildren();
  if(phase==='waiting'||phase==='approval')controls.append(button('Kontrolü devral',()=>take()));
  if(phase==='manual'){
   city.value=String(frame.city);filter.value=String(frame.filter);
   controls.append(city,filter,button('Hafize’ye geri ver',()=>give()));
  }
  if(phase==='approval')controls.append(button('Aramayı onayla',()=>void run('approve',{approval:frame?.approval})));
  doc.defaultView?.clearTimeout(timer);
  timer=doc.defaultView?.setTimeout(()=>stop('Süre doldu. Testi yeniden başlat.'),phase==='approval'?29000:115000);
 }
 async function run(kind:string,fields:Record<string,unknown>={}){
  if(closed||busy)return false;
  busy=true;
  controls.replaceChildren();status.textContent='Yerel Chromium yanıtı bekleniyor…';
  try{
   const next=await client.exercise(kind,frame,fields,abort.signal);
   if(closed)return false;
   frame=next;render();return true;
  }catch{
   stop(kind==='approve'?'İşlem sonucu bilinmiyor. Tekrar gönderilmedi.':'Yerel bağlantı veya oturum kesildi. Test durduruldu.');
   return false;
  }finally{busy=false;}
 }
 function take(){
  if(busy||!['waiting','approval'].includes(String(frame?.phase)))return false;
  void run('take');return true;
 }
 function give(){
  if(busy||frame?.phase!=='manual')return false;
  if(!/^[a-zA-ZçğıöşüÇĞİÖŞÜ ]{1,40}$/.test(city.value)||!city.value.trim()){
   status.textContent='Yalnızca şehir adını yaz.';city.focus();return false;
  }
  void run('edit',{city:city.value,filter:filter.value}).then(ok=>{if(ok)void run('return');});
  return true;
 }
 root.append(status,image,controls,button('Durdur',()=>stop()));
 stage.append(root);
 doc.addEventListener('visibilitychange',hide);
 doc.defaultView?.addEventListener('pagehide',hide);
 void run('start');
 return {take,give,stop};
}
