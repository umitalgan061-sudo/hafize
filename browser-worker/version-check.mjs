import {FINGERPRINT} from './fingerprint.mjs';
// One request at start: does this helper run the code the live Hafize expects? It sends nothing about
// the computer, and a failure only means no answer.
export const VERSIONS_URL='https://hafize-free.onrender.com/api/browser/versions';
const TLS_CODES=/^(?:UNABLE_TO_GET_ISSUER_CERT(?:_LOCALLY)?|UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_[A-Z_]+|ERR_TLS_[A-Z_]+|ERR_SSL_[A-Z_]+|UNABLE_TO_DECRYPT_[A-Z_]+|ERR_OSSL_[A-Z_]+)$/;
const DNS_CODES=/^(?:ENOTFOUND|EAI_AGAIN|EAI_FAIL|EAI_NONAME|UND_ERR_DNS)$/;
const TIMEOUT_CODES=/^(?:ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|ESOCKETTIMEDOUT)$/;
/** Why a request to the live app failed, as a fixed code: never a URL, header or body. */
export function classifyFetchError(error){
 const chain=[];for(let e=error,i=0;e&&i<5;e=e.cause,i++)chain.push(e);
 const code=chain.map(e=>typeof e?.code==='string'?e.code:'').find(c=>/^[A-Z][A-Z0-9_]{2,40}$/.test(c))||null;
 const text=chain.map(e=>String(e?.message||'')).join(' ');
 const timedOut=chain.some(e=>e?.name==='TimeoutError')||/time(?:d )?out/i.test(text);
 const proxy=text.match(/Proxy response \((\d{3})\)/i);
 if(proxy)return {kind:'PROXY',status:Number(proxy[1])};
 if(code&&TLS_CODES.test(code)||/certificate|self[- ]signed|\bssl\b|\btls\b/i.test(text))return {kind:'TLS',code};
 if(timedOut||code&&TIMEOUT_CODES.test(code))return {kind:'TIMEOUT',code};
 if(code&&DNS_CODES.test(code))return {kind:'DNS',code};
 if(/redirect/i.test(text))return {kind:'HTTP',code:'REDIRECT'};
 return {kind:'NETWORK',code};
}
/** The live app's expected hashes, or why they could not be read. */
export async function readLiveVersions(fetcher=fetch,timeoutMs=8000){
 let response;
 try{response=await fetcher(VERSIONS_URL,{redirect:'error',signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/json'}});}
 catch(error){return {versions:null,failure:classifyFetchError(error)};}
 if(!response.ok)return {versions:null,failure:{kind:'HTTP',status:response.status}};
 try{
  const text=await response.text();if(text.length>2048)return {versions:null,failure:{kind:'BAD_BODY'}};
  const body=JSON.parse(text);
  const versions={companion:FINGERPRINT.test(body?.companion)?body.companion:null,worker:FINGERPRINT.test(body?.worker)?body.worker:null,commit:typeof body?.commit==='string'&&/^[a-f0-9]{40}$/.test(body.commit)?body.commit:null};
  return versions.companion?{versions,failure:null}:{versions,failure:{kind:'BAD_BODY'}};
 }catch(error){return {versions:null,failure:error?.name==='TimeoutError'?{kind:'TIMEOUT'}:{kind:'BAD_BODY'}};}
}
export async function expectedVersions(fetcher=fetch,timeoutMs=8000){return (await readLiveVersions(fetcher,timeoutMs)).versions;}
const nodeHasSystemCa=(version)=>{const [major,minor]=String(version).replace(/^v/,'').split('.').map(Number);return major>=23&&!(major===23&&minor<8)||major===22&&minor>=15;};
/** Turkish text (plus a command where one helps) for why the live version could not be read. `updater` adds
 * that nothing was changed. It never suggests turning TLS checks off. */
export function liveFailureMessage(failure,{platform=process.platform,node=process.version,command='node scripts/companion-update.mjs',systemCa=process.execArgv.includes('--use-system-ca'),updater=true}={}){
 const kind=failure?.kind,code=failure?.code?' ('+failure.code+')':'',stop=updater?' Guncelleme yapilmadi.':'';
 const retry=command.replace(/^node /,'');
 if(kind==='TLS'){
  const why='Canli Hafize surumu okunamadi: HTTPS sertifika zinciri dogrulanamadi'+code+'.'+stop+' TLS dogrulamasi kapatilmadi.';
  if(systemCa)return why+' Bilgisayarin sertifika deposu zaten kullaniliyor; kurumsal ag veya guvenlik yazilimi baglantinin arasina giriyor olabilir. BT biriminin onayli yontemini kullanin.';
  if(!nodeHasSystemCa(node))return why+' Node '+node+' sistem sertifika deposunu kullanamiyor; Node 22.15 veya ustune guncelleyip su komutla deneyin: node --use-system-ca '+retry;
  return why+(platform==='win32'?' Windows sertifika deposunu kullanmak icin su komutla deneyin: ':' Isletim sisteminin sertifika deposunu kullanmak icin su komutla deneyin: ')+'node --use-system-ca '+retry;
 }
 if(kind==='TIMEOUT')return 'Canli Hafize surumu okunamadi: sunucu zamaninda yanit vermedi (uykudan uyaniyor olabilir).'+stop+' Bir dakika sonra tekrar deneyin.';
 if(kind==='DNS')return 'Canli Hafize surumu okunamadi: hafize-free.onrender.com adi cozulemedi'+code+'.'+stop+' Internet veya DNS ayarini kontrol edin.';
 if(kind==='PROXY')return 'Canli Hafize surumu okunamadi: aradaki proxy sunucusu baglantiyi reddetti'+(Number.isInteger(failure.status)?' (HTTP '+failure.status+')':'')+'.'+stop+' Kurumsal agdaysaniz BT biriminin onayli yontemini kullanin; proxy atlatilmaz.';
 if(kind==='HTTP'&&failure.code==='REDIRECT')return 'Canli Hafize surumu okunamadi: istek baska bir adrese yonlendirildi ve guvenlik icin izlenmedi.'+stop;
 if(kind==='HTTP')return 'Canli Hafize surumu okunamadi: sunucu HTTP '+(Number.isInteger(failure.status)?failure.status:'hatasi')+' dondu.'+stop+' Biraz sonra tekrar deneyin.';
 if(kind==='BAD_BODY')return 'Canli Hafize surum bilgisi beklenen bicimde degil.'+stop;
 return 'Canli Hafize surumu okunamadi: baglanti kurulamadi'+code+'.'+stop+' Internet baglantisini kontrol edip tekrar deneyin.';
}
export function versionLine(own,expected,failure=null){
 if(!expected?.companion)return failure?'Surum karsilastirilamadi. '+liveFailureMessage(failure,{command:'node scripts/companion-update.mjs --check',updater:false}):'Surum karsilastirilamadi: Hafize sunucusuna ulasilamadi.';
 if(own===expected.companion)return 'Yardimci guncel: canli Hafize ile ayni kod.';
 return 'Yardimci ESKI SURUM: canli Hafize farkli kod bekliyor. Guncellemek icin bu pencereyi kapatip "node scripts/companion-update.mjs" calistirin.';
}
export async function checkCompanionVersion(own,fetcher=fetch){const {versions,failure}=await readLiveVersions(fetcher);return versionLine(own,versions,failure);}
