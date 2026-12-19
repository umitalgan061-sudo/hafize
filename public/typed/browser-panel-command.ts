// Local, synchronous commands. Only the standalone user request may drive
// an existing browser tab; no model output or webpage text is interpreted.
export type BrowserPanelCommand =
  | {kind:'exercise'|'take'|'give'|'stopExercise'|'list'|'back'|'forward'|'reload'|'compare'|'single'|'closeTab'|'closePanel'|'exportExcel'}
  | {kind:'switch';index:number};
const ORDINALS:Readonly<Record<string,number>>=Object.freeze({birinci:1,ikinci:2,ucuncu:3,dorduncu:4,besinci:5,altinci:6,yedinci:7,sekizinci:8});
/** "buradaki bilgileri Excel'e aktar" on folded text: a local export of what Hafize read, never a new live-tab task. */
const EXPORT_EXCEL=/^(?:buradaki |bu sayfadaki |sayfadaki |sekmedeki |bu sekmedeki )?(?:bilgileri|verileri|tabloyu|tablolari|fiyatlari|urunleri|sonuclari) (?:excel['’]?e (?:aktar|aktarir misin|kaydet|cevir)|excel (?:olarak|dosyasi olarak) (?:indir|kaydet|ver|aktar))$/;
export function parseBrowserPanelCommand(raw:unknown):BrowserPanelCommand|null{
  if(typeof raw!=='string'||raw.length>180||/[\r\n"“”\x60<>]/u.test(raw))return null;
  const s=raw.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i').trim().replace(/[?!.…]+$/,'').trim();
  const t=s.replace(/^hafize[,:]?\s+(?=\S)/,'').replace(/^lutfen\s+/,'').replace(/\s+lutfen$/,'').replace(/\s+/g,' ');
  if(!raw.includes('?')){
    if(t==='tarayici devir testini baslat')return {kind:'exercise'};
    if(t==='kontrolu devral'||t==='ben devam edecegim')return {kind:'take'};
    if(t==='geri verdim, kaldigin yerden devam et')return {kind:'give'};
    if(t==='tarayici testini durdur')return {kind:'stopExercise'};
  }
  const index=/^(?:(\d{1,2})\.?|(\w+)) sekmeye (?:gec|gecer misin|gecebilir misin)$/.exec(t);
  if(index){
    const n=index[1]?Number(index[1]):ORDINALS[index[2]!];
    if(Number.isSafeInteger(n)&&n!>=1&&n!<=8)return {kind:'switch',index:n!-1};
    return null;
  }
  if(/^(?:(?:acik |butun |tum )?sekmeleri|acik olan (?:butun |tum )?sekmeleri) (?:listele|goster)$/.test(t))return {kind:'list'};
  if(/^(?:(?:aktif |acik |bu )?sekmeyi|bu sayfayi) (?:yenile|yeniden yukle)$/.test(t))return {kind:'reload'};
  if(/^(?:tarayicida|sekmeyi|sayfada) geri git$/.test(t))return {kind:'back'};
  if(/^(?:tarayicida|sekmeyi|sayfada) ileri git$/.test(t))return {kind:'forward'};
  if(/^(?:butun |tum |acik )?sekmeleri yan yana (?:goster|ac)$/.test(t))return {kind:'compare'};
  if(/^(?:tek sekme gorunumune gec|yan yana gorunumu kapat)$/.test(t))return {kind:'single'};
  if(/^(?:aktif |acik |bu )?sekmeyi kapat$/.test(t))return {kind:'closeTab'};
  if(/^(?:hafize )?tarayiciyi kapat$/.test(t))return {kind:'closePanel'};
  // What Hafize last read from the live tab, as an Excel file: "buradaki bilgileri Excel'e aktar".
  if(EXPORT_EXCEL.test(t))return {kind:'exportExcel'};
  return null;
}
/** A task for the shared live tab, in the user's own words. Only an explicit
 * "canlı sekmede …" request starts one; the model then picks each step. */
export function parseLiveTabTask(raw:unknown):string|null{
  if(typeof raw!=='string'||raw.length>400||/[\r\n`<>]|https?:\/\//iu.test(raw))return null;
  const goal=raw.replace(/\s+/g,' ').trim();
  const t=goal.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
  const m=/^(?:hafize[,:]?\s+)?(?:lutfen\s+)?canli sekmede[,:]?\s+(.+)$/.exec(t);
  if(!m||m[1]!.replace(/[^\p{L}\p{N}]/gu,'').length<3)return null;
  return goal;
}

// ---- Natural-language browser intent (no “canlı sekmede” needed).
// Decided locally and conservatively: a plain knowledge question stays in the
// chat. The caller starts the live tab only when the paired companion can open
// the general web (or, for “this page”, when a live tab is already open).
/** open: the request is only “open this site”, so the panel can open it at once, with no model step. */
export type BrowserIntent={goal:string;scope:'site'|'web'|'page';open?:string};
const SITES:Readonly<Record<string,string>>=Object.freeze({
 google:'google.com',youtube:'youtube.com',github:'github.com',wikipedia:'wikipedia.org',vikipedi:'wikipedia.org',booking:'booking.com',trivago:'trivago.com.tr',airbnb:'airbnb.com',tripadvisor:'tripadvisor.com.tr',
 trendyol:'trendyol.com',hepsiburada:'hepsiburada.com',sahibinden:'sahibinden.com',amazon:'amazon.com.tr',n11:'n11.com',yandex:'yandex.com.tr',bing:'bing.com',duckduckgo:'duckduckgo.com',
 linkedin:'linkedin.com',reddit:'reddit.com',stackoverflow:'stackoverflow.com',instagram:'instagram.com',enuygun:'enuygun.com',obilet:'obilet.com',etstur:'etstur.com',jollytur:'jollytur.com',tatilsepeti:'tatilsepeti.com',
 chatgpt:'chatgpt.com',facebook:'facebook.com',twitter:'x.com',netflix:'netflix.com',whatsapp:'web.whatsapp.com',gmail:'mail.google.com',spotify:'open.spotify.com',
 eksisozluk:'eksisozluk.com',hurriyet:'hurriyet.com.tr',haberturk:'haberturk.com',ntv:'ntv.com.tr',sozcu:'sozcu.com.tr',akakce:'akakce.com',cimri:'cimri.com',yemeksepeti:'yemeksepeti.com',getir:'getir.com'
});
const fold=(s:string)=>s.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
function near(a:string,b:string){
 if(a===b)return true;
 // Typos keep the first letter; this also keeps everyday words like “bilet” from matching “obilet”.
 if(Math.abs(a.length-b.length)>1||b.length<5||a[0]!==b[0])return false;
 let i=0,j=0,edits=0;
 while(i<a.length&&j<b.length){
  if(a[i]===b[j]){i++;j++;continue;}
  if(++edits>1)return false;
  if(a.length>b.length)i++;else if(b.length>a.length)j++;else if(a[i+1]===b[j]&&a[i]===b[j+1]){i+=2;j+=2;}else{i++;j++;}
 }
 return edits+(a.length-i)+(b.length-j)<=1;
}
// Turkish case endings after a name or domain: google'ı, githuba, booking.com'da …
const SUFFIX=/(?:'|’)?(?:yi|yu|yı|yü|i|ı|u|ü|ya|ye|a|e|da|de|ta|te|dan|den|tan|ten|daki|deki|taki|teki|nin|nın|nun|nün|in|ın|un|ün)$/;
function siteMatch(words:string[]):{host:string;used:number[]}|null{
 // Two-word names (“ekşi sözlük”, “stack overflow”, “tatil sepeti”) are also tried joined.
 const tries:[string,number[]][]=[...words.map((w,i):[string,number[]]=>[w,[i]]),...words.slice(1).map((w,i):[string,number[]]=>[words[i]+w,[i,i+1]])];
 for(const [w,used] of tries){
  const bare=w.replace(/['’]/g,'');
  const domain=/^((?:[a-z0-9-]+\.)+(?:com|net|org|io|dev|app|edu|gov|info|co)(?:\.tr)?|[a-z0-9-]+\.tr)(?:['’][a-z]+)?$/.exec(w);
  if(domain)return {host:domain[1]!,used};
  for(const cand of [bare,w.replace(SUFFIX,'')])for(const [name,host] of Object.entries(SITES))if(near(cand,name))return {host,used};
  for(const [name,host] of Object.entries(SITES))if(bare.startsWith(name)&&bare.length-name.length<=4&&SUFFIX.test(bare.slice(name.length)))return {host,used};
 }
 return null;
}
const siteIn=(words:string[])=>siteMatch(words)?.host??null;
// Words that only say where to open it: “tarayıcında”, “yeni sekmede”, “Hafize'de”.
// Also a split case ending (“chatgpt yi”) and the domain ending left by dropped dots (“booking com”).
const BROWSER_WORD=/^(?:tarayicida|tarayicinda|tarayicimda|browserda|browserde|yeni|sekmede|kendi|hafizede|hafize|yi|yu|i|u|ye|ya|a|e|com|net|org|tr)$/;
const OPEN_ONLY=/^(?:(?:sitesini|sayfasini|adresini|uygulamasini|sitesine|sayfasina|ana sayfasini) )?(?:ac|acar misin|acabilir misin|acsana|git|gir|ziyaret et)$/;
const OPEN=/(?:^| )(?:ac|acar misin|acabilir misin|acsana|acar mısın|git|gir|bak|goster|ziyaret et)(?: lutfen)?$/;
const KNOWLEDGE=/(?:^| )(?:nedir|kimdir|ne demek|ne demektir|neden|nicin|nasil yapilir|ne zaman|kac yasinda|anlami ne)$/;
const RESEARCH=/(?:^| )(?:ara(?:stir|str|tir|sitir)|karsilastir|karsilastr|incele|fiyatlar(?:in|ina|ini)? bak|fiyatina bak|fiyatlarina bak|bul|listele)(?:ir misin|abilir misin| lutfen)?$/;
const FRESH=/(?:otel|pansiyon|ucak|ucus|bilet|kiralik|satilik|ilan|fiyat|urun|restoran|rezervasyon|kampanya|indirim|tatil|konaklama|arac kirala|etkinlik|konser)/;
// Goods people compare across shops. They count as fresh only with a shopping
// word, so “telefonumdaki fotoğrafları listele” stays in the chat.
const PRODUCT=/(?:laptop|dizustu|bilgisayar|telefon|tablet|kulaklik|televizyon|kamera|monitor|paket)/;
const SHOPPING=/(?:en uygun|en ucuz|en iyi|en hesapli|uygun fiyat|fiyat|model|karsilastir)/;
const fresh=(t:string)=>FRESH.test(t)||PRODUCT.test(t)&&SHOPPING.test(t);
const WEBWORD=/(?:internette|internetten|webde|web de|sitelerde|sitelerden|kaynak|kaynag|tarayicida|online)/;
// “iki sitede”, “üç farklı kaynağı”: several sources, so the open page alone is not enough.
const MANY=/(?:^| )(?:iki|uc|dort|bes|farkli|birkac|baska|diger|cesitli|birden fazla) (?:farkli )?(?:site|sitede|siteden|sitelerde|kaynak|kaynag|kaynakta|sayfa)/;
// Tab commands for an open live tab: “ikinci sekmeye geç”, “bu sekmeyi kapat”.
const TAB=/(?:^| )sekme(?:ye|yi|si|sine|sini)? (?:gec|don|kapat)(?: lutfen)?$/;
// Moves that only make sense on the open page: “ikinci sonucu aç”, “şu an hangi sayfadayız”, “formu doldur …”.
// The caller uses a page scope only while a live tab is open; otherwise the message stays in the chat.
const ON_PAGE=/^(?:(?:birinci|ilk|ikinci|ucuncu|dorduncu|besinci|son|[1-9])\.? (?:sonucu|sonuca|linki|linke|baglantiyi|baglantiya|haberi|ilani|urunu) (?:ac|tikla|git|gir)$|^(?:su an |simdi )?(?:hangi sayfadayiz|hangi sayfadasin|hangi sitedeyiz|hangi sitedesin|neredeyiz|nerdeyiz)$|^(?:bu )?formu doldur(?: |$))/;
const PAGE=/(?:^| )(?:bu|su|acik|aktif) (?:sayfa|site|sekme|internet sitesi|web sitesi)|(?:^| )(?:sayfada|sayfanin|sitede|sitenin|sekmede|sekmenin|sayfadaki|sitedeki|sekmedeki)(?: |$)/;
const SCROLL=/^(?:biraz |birazcik |hafif |az )?(?:asagi|yukari) (?:kaydir|in|cik)(?: lutfen)?$|^sayfayi (?:asagi|yukari) kaydir$|^(?:sayfanin )?(?:sonuna|basina|en altina|en ustune|en asagiya|en yukariya) (?:in|git|cik|kaydir)(?: lutfen)?$/;
// “internette X ara”, “webde X'e bak”: the user names the web as the place to look.
const WEBSEARCH=/^(?:internette|internetten|webde|online olarak|online) .+ (?:ara|arat|bak|bul|araştır|arastir|incele)$/;
// The research verb may come before a short place or audience: “ilanlarını araştır Kızılay”, “karşılaştır Side için”.
const RESEARCH_THEN=/(?:^| )(?:ara(?:stir|str|tir|sitir)|karsilastir|incele|listele)(?: [^ ]+){1,2}$/;
export function parseBrowserIntent(raw:unknown):BrowserIntent|null{
 if(typeof raw!=='string'||raw.length>300||/[\r\n`<>]/u.test(raw))return null;
 const urls=raw.match(/https?:\/\/\S+/giu)||[];
 if(urls.length>1||urls.some(u=>!/^https:\/\//i.test(u)))return null;
 const goal=raw.replace(/\s+/g,' ').trim();
 let t=fold(goal).replace(/https:\/\/\S+/g,' adres ').replace(/^hafize[,:]?\s+/,'').replace(/[?!.,;:]+/g,' ').replace(/\s+/g,' ').trim().replace(/^lutfen /,'').replace(/ lutfen$/,'');
 if(t.length<3)return null;
 const asked=/\?\s*$/.test(goal);
 if(KNOWLEDGE.test(t)||EXPORT_EXCEL.test(t))return null;
 if(SCROLL.test(t)||TAB.test(t)||ON_PAGE.test(t))return {goal,scope:'page'};
 const words=t.split(' ');
 const page=PAGE.test(t)&&/(?:incele|bak|oku|anlat|ozetle|kaydir|tikla|bul|karsilastir|fiyat|listele|goster|ne yaziyor|ne var)/.test(t);
 if(page&&!urls.length&&!siteIn(words)&&!MANY.test(t))return {goal,scope:'page'};
 const match=urls.length?null:siteMatch(words);
 const site=urls.length?'adres':match?.host??null;
 if(match&&OPEN.test(t)&&OPEN_ONLY.test(words.filter((w,i)=>!match.used.includes(i)&&!BROWSER_WORD.test(w)).join(' ')))return {goal,scope:'site',open:'https://'+match.host+'/'};
 if(site&&(OPEN.test(t)||RESEARCH.test(t)||/(?:^| )(?:ara|arat|bak|bul|listele)$/.test(t)||/(?:sitesini|sayfasini|adresini|depomu|hesabimi|profilimi) (?:ac|incele|goster)/.test(t)||/(?:de|da|te|ta) (?:ara|arat|bak|bul)$/.test(t)))return {goal,scope:'site'};
 // “X'i tarayıcında aç” for a site Hafize does not know by name: the live tab finds it.
 if(OPEN.test(t)&&words.some(w=>/^(?:tarayicida|tarayicinda|tarayicimda|browserda|browserde)$/.test(w))&&words.length>=3)return {goal,scope:'web'};
 if(asked&&!RESEARCH.test(t))return null;
 if(RESEARCH.test(t)&&(fresh(t)||WEBWORD.test(t)||MANY.test(t)))return {goal,scope:'web'};
 if(WEBSEARCH.test(t)||RESEARCH_THEN.test(t)&&fresh(t))return {goal,scope:'web'};
 if(/^(?:internette|webde|google ?da|googleda) (?:ara|arat|bak)\b/.test(t)||/ (?:internette|webde) (?:ara|arat|bak)$/.test(t))return {goal,scope:'web'};
 return null;
}
// Short live-tab replies. Only meaningful while a live tab is open; the caller
// checks that, because “devam et” on its own usually means “keep writing”.
export function parseLiveTabReply(raw:unknown):{kind:'take'|'give'|'stopExercise'}|null{
 if(typeof raw!=='string'||raw.length>60||/[\r\n]/.test(raw))return null;
 const t=fold(raw).replace(/^hafize[,:]?\s+/,'').replace(/[?!.,]+/g,' ').replace(/\s+/g,' ').trim().replace(/^lutfen /,'').replace(/ lutfen$/,'');
 if(/^(?:kontrolu (?:bana ver|ben alayim|devral|devraliyorum|aliyorum)|kontrol bende|ben devralayim|ben devraliyorum|dur ben yapayim|bekle ben yapayim)$/.test(t))return {kind:'take'};
 if(/^(?:devam et|devam|sen devam et|kaldigin yerden devam et|kontrolu (?:geri )?(?:sana )?veriyorum|kontrolu geri ver|geri verdim|hafizeye geri ver|tamam devam et)$/.test(t))return {kind:'give'};
 if(/^(?:dur|durdur|hafizeyi durdur|gorevi durdur|tarayici gorevini durdur|iptal|vazgec|(?:calismayi|isi|islemi|aramayi|gezinmeyi) (?:durdur|bitir|kes))$/.test(t))return {kind:'stopExercise'};
 return null;
}
