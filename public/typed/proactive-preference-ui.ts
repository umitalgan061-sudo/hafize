// A lasting-preference offer under an answer (gap analysis: learning from corrections with
// permission). When the user states how Hafize should behave from now on and the answer did not
// already save it, a card shows the exact note. Nothing is stored until the user reads and edits it
// and presses the button; the note goes to the same owner memory the Hafıza panel lists and deletes.
export type PreferenceOffer={note:string};
const API='/api/memory';
const authFetch=(path:string,init?:RequestInit)=>((globalThis as typeof globalThis & {HafizeAuth?:{fetch:typeof fetch}}).HafizeAuth?.fetch??globalThis.fetch.bind(globalThis))(path,init);
const B='(?<![\\p{L}])',E='(?![\\p{L}])';
// Words that make a statement lasting rather than about this one answer.
const lasting=new RegExp(`${B}(?:bundan (?:sonra|böyle)|artık|her zaman|hep|daima|asla|hiçbir zaman|hiç bir zaman|bir daha|genelde|varsayılan olarak)${E}`,'iu');
const address=new RegExp(`${B}(?:bana|beni) .{1,40} diye (?:hitap et|seslen|çağır)`,'iu');
// Things the card never offers to keep: secrets, health and money details, and anything a page or a
// mail asked for. The user can still ask Hafize directly.
const sensitive=/(?:parola|şifre|api\s*key|anahtar(?:ı|ım)?\s*(?:şu|=)|token|kart numara|iban|tc kimlik|kimlik numara|hastalı|teşhis|ilaç|tedavi|maaş|borç|kredi notu)/iu;
const quoted=/(?:e-?postada|sayfada|mesajda|sitede) (?:yazıyor|diyor)/iu;
const declined=/(?:hatırlama|kaydetme|hafızaya alma|not alma)\s*[.!?]?\s*$/iu;
const question=/\?\s*$/u;
/** Returns the note to offer, or null when the message is not a lasting preference. */
export function proposePreference(user:string):PreferenceOffer|null{
  const text=user.replace(/\s+/g,' ').trim();
  if(text.length<8||text.length>300||question.test(text)||sensitive.test(text)||quoted.test(text)||declined.test(text))return null;
  if(!lasting.test(text)&&!address.test(text))return null;
  // "Hayır," / "Yanlış," only open a correction; the lasting part is what stays.
  const body=text.replace(/^(?:hayır|yok|yanlış|olmadı|öyle değil)[\s,.!:-]+/iu,'').replace(/^[\s,.;:-]+|[\s,.;:]+$/g,'').trim();
  if(body.length<8)return null;
  return {note:`Kullanıcı tercihi: ${body.charAt(0).toLocaleUpperCase('tr')+body.slice(1)}`.slice(0,300)};
}
const uncertain=()=>({ok:false as const,uncertain:true as const,text:'Tercihin kaydedilip kaydedilmediği doğrulanamadı. Yeniden kaydetmeden önce Hafıza panelini kontrol et.'});
const errors:Record<string,string>={
  AUTH_REQUIRED:'Oturum açılması gerekiyor. Tercih kaydedilmedi.',
  MEMORY_FULL:'Hafıza dolu. Tercih kaydedilmedi; Hafıza panelinden eski notları gözden geçirebilirsin.',
  INVALID_MEMORY_CONTENT:'Not metni geçersiz. Tercih kaydedilmedi.',
  MEMORY_SECRET_BLOCKED:'Bu notta gizli bilgi görünüyor; güvenlik için kaydedilmedi.'
};
/** Saves the note and reports only what the server confirmed. */
export async function submitPreference(api:typeof fetch,note:string):Promise<{ok:true;id:string;created:boolean;text:string}|{ok:false;uncertain?:true;text:string}>{
  const content=note.replace(/\s+/g,' ').trim();
  if(content.length<8)return {ok:false,text:'Not çok kısa. Tercih kaydedilmedi.'};
  if(content.length>300)return {ok:false,text:'Not 300 karakteri geçmemeli. Tercih kaydedilmedi.'};
  if(sensitive.test(content))return {ok:false,text:'Bu notta gizli veya hassas bilgi var; güvenlik için kaydedilmedi.'};
  try{
    const response=await api(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({content,kind:'semantic',tags:['tercih','kullanıcı onaylı']})});
    let data:Record<string,unknown>|null=null;try{data=await response.json();}catch{}
    const record=data?.record as {id?:unknown;content?:unknown}|undefined;
    if(response.ok&&typeof record?.id==='string'&&record.id&&typeof record.content==='string'){
      const created=response.status===201;
      return {ok:true,id:record.id,created,text:created?'Tercihini kaydettim. Hafıza panelinden görebilir, düzenleyebilir veya silebilirsin.':'Bu tercih zaten kayıtlıydı; yeni not eklenmedi.'};
    }
    const code=typeof data?.error==='string'?data.error:typeof (data?.error as {code?:unknown})?.code==='string'?String((data!.error as {code:string}).code):typeof data?.code==='string'?data.code:'';
    return !response.ok&&Object.hasOwn(errors,code)?{ok:false,text:errors[code]!}:uncertain();
  }catch{return uncertain();}
}
const make=<K extends keyof HTMLElementTagNameMap>(doc:Document,tag:K,text='')=>{const node=doc.createElement(tag);node.textContent=text;return node;};
export function mountPreferenceOffer(article:HTMLElement,offer:PreferenceOffer,doc:Document=article.ownerDocument,api=authFetch){
  if(article.querySelector('.hafize-proactive-offer'))return;
  const card=make(doc,'section');card.className='hafize-proactive-offer hafize-preference-offer';
  const title=make(doc,'strong','Bunu kalıcı tercih olarak hatırlayayım mı?');
  const note=make(doc,'textarea');note.value=offer.note;note.maxLength=300;note.rows=2;note.setAttribute('aria-label','Kaydedilecek tercih');
  const meta=make(doc,'small','Yalnız sen onaylarsan kaydedilir · Hafıza panelinden silebilirsin · Gizli bilgi kaydedilmez');
  const save=make(doc,'button','Tercihi kaydet');save.type='button';save.className='message-action';
  const skip=make(doc,'button','Kaydetme');skip.type='button';skip.className='message-action';
  const status=make(doc,'p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  card.append(title,note,meta,save,skip,status);
  skip.addEventListener('click',()=>card.remove());
  save.addEventListener('click',async()=>{
    save.disabled=true;skip.disabled=true;note.disabled=true;status.textContent='Tercih kaydediliyor…';
    const result=await submitPreference(api,note.value);
    status.textContent=result.text;
    if(result.ok){save.textContent='Tercih kaydedildi';skip.remove();}
    else if('uncertain' in result&&result.uncertain){save.textContent='Kayıt doğrulanamadı';skip.disabled=false;}
    else{save.disabled=false;skip.disabled=false;note.disabled=false;}
  });
  article.append(card);
}
