const SOURCE_URL='https://mvalentsev.github.io/awesome-free-ai-coding/index.json';
const SOURCE_REPOSITORY='https://github.com/mvalentsev/awesome-free-ai-coding';
const SOURCE_SITE='https://mvalentsev.github.io/awesome-free-ai-coding';
export const FREE_CODING_CATALOG_MAX_AGE_MS=14*24*60*60_000;
export const FREE_CODING_CATALOG_CACHE_MS=12*60*60_000;
export const FREE_CODING_CATALOG_MAX_BYTES=4*1024*1024;
const MAX_ENTRIES=220;
const CATEGORIES=new Set(['agent-cli','api-free-tier','trial','aggregator']);
const DATA_USE=new Set(['yes','no','opt-out','unknown']);
const ID=/^[a-z0-9][a-z0-9-]{0,79}$/;
type Category='agent-cli'|'api-free-tier'|'trial'|'aggregator';
type DataUse='yes'|'no'|'opt-out'|'unknown';
export type FreeCodingOffer=Readonly<{id:string;name:string;category:Category;providerUrl:string;pageUrl:string;cardRequired:boolean;offering:string;limits:string;lastVerified:string;models:readonly string[];modelIds:readonly string[];openAiCompatible:boolean;baseUrl:string|null;keyUrl:string|null;dataUse:DataUse;provisional:boolean}>;
export type FreeCodingCatalogMode='summary'|'apis'|'agents'|'no-card';
type Snapshot=Readonly<{generated:string;offers:readonly FreeCodingOffer[]}>;
export type FreeCodingCatalogStatus=Readonly<{source:string;repository:string;freshness:'fresh'|'stale'|'unavailable';generatedAt:string|null;ageDays:number|null;fetchedAt:string|null;totalOffers:number;categories:Readonly<Record<Category,number>>;openAiCompatibleOffers:number;noCardOpenAiCompatibleOffers:number;staleOffers:number;providersEnabled:false;offers:readonly FreeCodingOffer[];lastError:string|null}>;
function isObject(value:unknown):value is Record<string,unknown>{return value!==null&&typeof value==='object'&&!Array.isArray(value);}
function cleanText(value:unknown,max=600):string{return typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';}
function dateOnly(value:unknown):number{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return Number.NaN;const time=Date.parse(value+'T00:00:00.000Z');return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time:Number.NaN;}
function httpsUrl(value:unknown,optional=true):string|null{
 if(value===undefined||value===null||value===''){if(optional)return null;throw Error('FREE_CODING_CATALOG_URL_INVALID');}
 if(typeof value!=='string'||value.length>800)throw Error('FREE_CODING_CATALOG_URL_INVALID');
 let url:URL;try{url=new URL(value);}catch{throw Error('FREE_CODING_CATALOG_URL_INVALID');}
 if(url.protocol!=='https:'||!url.hostname||url.username||url.password||url.hash)throw Error('FREE_CODING_CATALOG_URL_INVALID');
 return url.toString();
}
function stringList(value:unknown,maxItems:number,maxLength:number):string[]{
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.length>maxItems)throw Error('FREE_CODING_CATALOG_SCHEMA_INVALID');
 return [...new Set(value.map(item=>{if(typeof item!=='string'||!item.trim()||item.length>maxLength)throw Error('FREE_CODING_CATALOG_SCHEMA_INVALID');return cleanText(item,maxLength);}))];
}
function normalizeOffer(raw:unknown,now:number,generatedTime:number):FreeCodingOffer{
 if(!isObject(raw)||typeof raw.id!=='string'||!ID.test(raw.id)||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>160||typeof raw.category!=='string'||!CATEGORIES.has(raw.category)||typeof raw.card_required!=='boolean')throw Error('FREE_CODING_CATALOG_ENTRY_INVALID');
 const verified=dateOnly(raw.last_verified);
 if(!Number.isFinite(verified)||verified>now||verified>generatedTime)throw Error('FREE_CODING_CATALOG_DATE_INVALID');
 const api=isObject(raw.api)?raw.api:null;
 const compatible=api?.openai_compatible===true;
 const baseUrl=api?httpsUrl(api.base_url):null;
 const keyUrl=api?httpsUrl(api.key_url):null;
 if(compatible&&!baseUrl)throw Error('FREE_CODING_CATALOG_API_INVALID');
 const modelRows=Array.isArray(raw.models)?raw.models:[];
 if(modelRows.length>100)throw Error('FREE_CODING_CATALOG_MODELS_INVALID');
 const models=[...new Set(modelRows.flatMap(item=>isObject(item)&&typeof item.family==='string'&&item.family.trim()&&item.family.length<=160?[cleanText(item.family,160)]:[]))].slice(0,100);
 const modelIds=api?stringList(api.model_ids,150,200):[];
 const dataUse=isObject(raw.data_use)&&typeof raw.data_use.trains==='string'&&DATA_USE.has(raw.data_use.trains)?raw.data_use.trains as DataUse:'unknown';
 const pageUrl=httpsUrl(raw.page,false)!;
 const providerUrl=httpsUrl(raw.url,false)!;
 return Object.freeze({id:raw.id,name:cleanText(raw.name,160),category:raw.category as Category,providerUrl,pageUrl,cardRequired:raw.card_required,offering:cleanText(raw.offering,600),limits:cleanText(raw.limits,1800),lastVerified:String(raw.last_verified),models:Object.freeze(models),modelIds:Object.freeze(modelIds),openAiCompatible:compatible,baseUrl,keyUrl,dataUse,provisional:raw.provisional===true});
}
export function validateFreeCodingCatalog(payload:unknown,options:{now?:number;maxAgeMs?:number}={}):Snapshot{
 const now=options.now??Date.now(),maxAgeMs=options.maxAgeMs??FREE_CODING_CATALOG_MAX_AGE_MS;
 if(!isObject(payload)||payload.source!==SOURCE_REPOSITORY||payload.site!==SOURCE_SITE||!Array.isArray(payload.entries)||payload.entries.length<1||payload.entries.length>MAX_ENTRIES)throw Error('FREE_CODING_CATALOG_SCHEMA_INVALID');
 const generatedTime=dateOnly(payload.generated);
 if(!Number.isFinite(generatedTime)||generatedTime>now||now-generatedTime>maxAgeMs)throw Error('FREE_CODING_CATALOG_STALE_OR_FUTURE');
 const ids=new Set<string>(),offers:FreeCodingOffer[]=[];
 for(const raw of payload.entries){
  if(!isObject(raw)||typeof raw.id!=='string'||!ID.test(raw.id))throw Error('FREE_CODING_CATALOG_ENTRY_INVALID');
  if(ids.has(raw.id))throw Error('FREE_CODING_CATALOG_DUPLICATE_ID');
  ids.add(raw.id);
  if(raw.archived===true||raw.delisted)continue;
  offers.push(normalizeOffer(raw,now,generatedTime));
 }
 if(!offers.length)throw Error('FREE_CODING_CATALOG_EMPTY');
 return Object.freeze({generated:String(payload.generated),offers:Object.freeze(offers)});
}
async function boundedText(response:Response):Promise<string>{
 if(!response.ok)throw Error('FREE_CODING_CATALOG_FETCH_FAILED');
 const declared=Number(response.headers.get('content-length')||0);
 if(Number.isFinite(declared)&&declared>FREE_CODING_CATALOG_MAX_BYTES)throw Error('FREE_CODING_CATALOG_TOO_LARGE');
 if(!response.body)throw Error('FREE_CODING_CATALOG_EMPTY');
 const reader=response.body.getReader(),decoder=new TextDecoder();let text='',bytes=0;
 try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>FREE_CODING_CATALOG_MAX_BYTES){await reader.cancel();throw Error('FREE_CODING_CATALOG_TOO_LARGE');}text+=decoder.decode(part.value,{stream:true});}text+=decoder.decode();}
 finally{reader.releaseLock();}
 return text;
}
function safeError(error:unknown):string{return error instanceof Error&&/^FREE_CODING_CATALOG_[A-Z0-9_]+$/.test(error.message)?error.message:'FREE_CODING_CATALOG_REFRESH_FAILED';}
export function createFreeCodingOfferCatalog({fetchImpl=globalThis.fetch,now=Date.now}:{fetchImpl?:typeof fetch;now?:()=>number}={}){
 let snapshot:Snapshot|null=null,fetchedAt=0,lastError:string|null=null,inFlight:Promise<FreeCodingCatalogStatus>|null=null;
 function status():FreeCodingCatalogStatus{
  if(!snapshot)return Object.freeze({source:SOURCE_URL,repository:SOURCE_REPOSITORY,freshness:'unavailable',generatedAt:null,ageDays:null,fetchedAt:null,totalOffers:0,categories:Object.freeze({'agent-cli':0,'api-free-tier':0,trial:0,aggregator:0}),openAiCompatibleOffers:0,noCardOpenAiCompatibleOffers:0,staleOffers:0,providersEnabled:false,offers:Object.freeze([]),lastError});
  const current=now(),generatedTime=dateOnly(snapshot.generated),age=Math.max(0,current-generatedTime),offers=snapshot.offers;
  const categories:Record<Category,number>={'agent-cli':0,'api-free-tier':0,trial:0,aggregator:0};
  for(const offer of offers)categories[offer.category]++;
  const compatible=offers.filter(offer=>offer.openAiCompatible);
  const staleOffers=offers.filter(offer=>current-dateOnly(offer.lastVerified)>FREE_CODING_CATALOG_MAX_AGE_MS).length;
  return Object.freeze({source:SOURCE_URL,repository:SOURCE_REPOSITORY,freshness:age<=FREE_CODING_CATALOG_MAX_AGE_MS?'fresh':'stale',generatedAt:snapshot.generated,ageDays:Math.floor(age/86_400_000),fetchedAt:new Date(fetchedAt).toISOString(),totalOffers:offers.length,categories:Object.freeze(categories),openAiCompatibleOffers:compatible.length,noCardOpenAiCompatibleOffers:compatible.filter(offer=>!offer.cardRequired).length,staleOffers,providersEnabled:false,offers,lastError});
 }
 async function refresh(signal?:AbortSignal):Promise<FreeCodingCatalogStatus>{
  if(snapshot&&now()-fetchedAt<FREE_CODING_CATALOG_CACHE_MS)return status();
  if(inFlight)return inFlight;
  const work=(async()=>{
   try{
    const timeout=AbortSignal.timeout(8_000),requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
    let response:Response;
    try{response=await fetchImpl(SOURCE_URL,{method:'GET',headers:{Accept:'application/json'},redirect:'error',cache:'no-store',signal:requestSignal});}
    catch(error){if(signal?.aborted)throw error;if(timeout.aborted)throw Error('FREE_CODING_CATALOG_TIMEOUT');throw Error('FREE_CODING_CATALOG_FETCH_FAILED');}
    const raw=await boundedText(response);
    let payload:unknown;try{payload=JSON.parse(raw);}catch{throw Error('FREE_CODING_CATALOG_JSON_INVALID');}
    snapshot=validateFreeCodingCatalog(payload,{now:now()});fetchedAt=now();lastError=null;
    return status();
   }catch(error){if(signal?.aborted)throw error;lastError=safeError(error);if(snapshot)return status();throw Error(lastError);}
   finally{inFlight=null;}
  })();
  inFlight=work;return work;
 }
 return Object.freeze({refresh,status});
}
export function freeCodingCatalogCommand(input:unknown):FreeCodingCatalogMode|null{
 if(typeof input!=='string'||/[\n\r]/.test(input))return null;
 const text=input.trim().toLocaleLowerCase('tr-TR').replace(/ı/g,'i').replace(/â/g,'a').replace(/\s+/g,' ').replace(/[?!.]+$/,'').trim();
 if(/^(?:ücretsiz|bedava) (?:yapay zeka )?kodlama kataloğu$/u.test(text))return 'summary';
 if(/^(?:ücretsiz|bedava) (?:yapay zeka )?kodlama apileri$/u.test(text))return 'apis';
 if(/^(?:ücretsiz|bedava) (?:yapay zeka )?kodlama ajanlari$/u.test(text))return 'agents';
 if(/^(?:ücretsiz|bedava) (?:yapay zeka )?kodlama kart istemeyenler$/u.test(text))return 'no-card';
 return null;
}
function printable(value:string):string{return value.replace(/[\r\n]+/g,' ').replace(/[|<>\x60*_\[\]{}]/g,' ').replace(/\s+/g,' ').trim();}
function short(value:string,max=180):string{return value.length>max?value.slice(0,max-1)+'…':value;}
function categoryLabel(category:Category):string{return category==='api-free-tier'?'API ücretsiz katman':category==='aggregator'?'API toplayıcı':category==='agent-cli'?'Kodlama ajanı':'Deneme';}
function offerLine(offer:FreeCodingOffer):string[]{
 const models=offer.modelIds.length?offer.modelIds.slice(0,5):offer.models.slice(0,5),more=Math.max(0,(offer.modelIds.length||offer.models.length)-models.length);
 const consent=offer.dataUse==='yes'?'Veriler model eğitimi/iyileştirmede kullanılabilir':offer.dataUse==='opt-out'?'Eğitim kullanımı için hesapta opt-out gerekebilir':offer.dataUse==='no'?'Listelenen politika: eğitimde kullanılmıyor':'Veri kullanımı belirsiz';
 return ['- **'+printable(offer.name)+'** · '+categoryLabel(offer.category)+' · '+(offer.cardRequired?'Kart gerekli':'Kart gerekmiyor')+' · doğrulama '+offer.lastVerified+(offer.provisional?' · geçici':''),...(models.length?['  Modeller: '+models.map(printable).join(', ')+(more?' (+'+more+')':'')]:[]),...(offer.baseUrl?['  API: '+offer.baseUrl+(offer.keyUrl?' · Anahtar: '+offer.keyUrl:'')]:[]),...(offer.limits?['  Koşullar: '+short(printable(offer.limits),240)]:[]),'  Veri: '+consent+' · [sağlayıcı bilgisi]('+offer.pageUrl+')'];
}
export function formatFreeCodingCatalog(status:FreeCodingCatalogStatus,mode:FreeCodingCatalogMode='summary'):string{
 if(status.freshness==='unavailable')return '**Ücretsiz AI Kodlama Kataloğu**\nDizin henüz yüklenmedi. Hata: '+(status.lastError??'FREE_CODING_CATALOG_UNAVAILABLE');
 const prefix=['**Awesome Free AI Coding — Hafize Keşif Kataloğu**','Kaynak snapshot: '+status.generatedAt+' · '+status.ageDays+' günlük · '+(status.freshness==='fresh'?'güncel':'eski kayıt')+'.','Aktif teklif: '+status.totalOffers+' · API ücretsiz katman: '+status.categories['api-free-tier']+' · toplayıcı: '+status.categories.aggregator+' · kodlama ajanı: '+status.categories['agent-cli']+' · deneme: '+status.categories.trial+'.','OpenAI uyumlu API: '+status.openAiCompatibleOffers+' · kart gerektirmeyen OpenAI uyumlu API: '+status.noCardOpenAiCompatibleOffers+' · eski satır: '+status.staleOffers+'.','Bu yalnızca keşif dizinidir: hiçbir API anahtarı alınmadı, hiçbir sağlayıcı etkinleştirilmedi ve ücretsiz kota garantisi verilmez.',''];
 let offers:FreeCodingOffer[],heading:string,limit=18;
 if(mode==='agents'){heading='**Kodlama ajanları ve IDE/CLI teklifleri**';offers=status.offers.filter(offer=>offer.category==='agent-cli').sort((a,b)=>Number(a.cardRequired)-Number(b.cardRequired)||b.lastVerified.localeCompare(a.lastVerified));}
 else if(mode==='no-card'){heading='**Kart gerektirmeyen OpenAI uyumlu API teklifleri**';offers=status.offers.filter(offer=>offer.openAiCompatible&&!offer.cardRequired).sort((a,b)=>Number(a.provisional)-Number(b.provisional)||b.lastVerified.localeCompare(a.lastVerified));}
 else if(mode==='apis'){heading='**OpenAI uyumlu ücretsiz API ve toplayıcılar**';offers=status.offers.filter(offer=>offer.openAiCompatible&&['api-free-tier','aggregator'].includes(offer.category)).sort((a,b)=>Number(a.cardRequired)-Number(b.cardRequired)||Number(a.provisional)-Number(b.provisional)||b.lastVerified.localeCompare(a.lastVerified));}
 else{heading='**Öne çıkan kartsız kodlama API’leri**';offers=status.offers.filter(offer=>offer.openAiCompatible&&!offer.cardRequired).sort((a,b)=>Number(a.provisional)-Number(b.provisional)||b.lastVerified.localeCompare(a.lastVerified));}
 const lines=offers.slice(0,limit).flatMap(offerLine);
 return [...prefix,heading,...(lines.length?lines:['Bu filtrede kayıt bulunamadı.']),(offers.length>limit?'İlk '+limit+' kayıt gösterildi; toplam '+offers.length+' teklif var. Daha fazla kayıt için API veya ajan filtre komutunu kullan.':''),...(status.lastError?['Son yenileme başarısız; son başarılı snapshot gösteriliyor. Hata: '+status.lastError]:[]),'','Kaynak: [GitHub deposu]('+SOURCE_REPOSITORY+') · [Canlı katalog]('+SOURCE_SITE+').'].filter(Boolean).join('\n');
}
