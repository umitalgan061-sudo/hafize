import {FINGERPRINT} from './fingerprint.mjs';
// One request at start: does this helper run the code the live Hafize expects? It sends nothing about
// the computer, and a failure only means no answer.
export const VERSIONS_URL='https://hafize-free.onrender.com/api/browser/versions';
export async function expectedVersions(fetcher=fetch,timeoutMs=8000){
 try{
  const response=await fetcher(VERSIONS_URL,{redirect:'error',signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/json'}});
  if(!response.ok)return null;
  const text=await response.text();if(text.length>2048)return null;
  const body=JSON.parse(text);
  return {companion:FINGERPRINT.test(body?.companion)?body.companion:null,worker:FINGERPRINT.test(body?.worker)?body.worker:null,commit:typeof body?.commit==='string'&&/^[a-f0-9]{40}$/.test(body.commit)?body.commit:null};
 }catch{return null;}
}
export function versionLine(own,expected){
 if(!expected?.companion)return 'Surum karsilastirilamadi: Hafize sunucusuna ulasilamadi.';
 if(own===expected.companion)return 'Yardimci guncel: canli Hafize ile ayni kod.';
 return 'Yardimci ESKI SURUM: canli Hafize farkli kod bekliyor. Guncellemek icin bu pencereyi kapatip "node scripts/companion-update.mjs" calistirin.';
}
export async function checkCompanionVersion(own,fetcher=fetch){return versionLine(own,await expectedVersions(fetcher));}
