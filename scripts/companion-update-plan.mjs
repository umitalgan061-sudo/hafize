import {liveFailureMessage} from '../browser-worker/version-check.mjs';
// What the Windows helper's updater may do, decided from facts alone so it can be tested without git.
// It updates only when GitHub's main and the live Hafize agree on the helper code, the checkout is clean
// on main, and the helper is not running a task. It never stops a program itself.
// `liveFailure` says why the live version could not be read; `portHolder` is 'helper', 'other' or 'free'.
export function planCompanionUpdate({branch,dirty,running,local,remote,expected,liveFailure=null,portHolder=null,messageOptions}){
 if(!expected)return {action:'stop',reason:'NO_LIVE_VERSION',cause:liveFailure?.kind??'UNKNOWN',message:liveFailure?liveFailureMessage(liveFailure,messageOptions):'Canli Hafize surumu okunamadi; guncelleme yapilmadi. Internet baglantisini kontrol edip tekrar deneyin.'};
 if(local===expected)return {action:'none',reason:'CURRENT',message:'Yardimci zaten guncel.'};
 if(branch!=='main')return {action:'stop',reason:'NOT_MAIN',message:`Depo "main" dalinda degil (${branch||'bilinmiyor'}); guncelleme yapilmadi.`};
 if(dirty)return {action:'stop',reason:'LOCAL_CHANGES',message:'Yardimci dosyalarinda yerel degisiklik var; ustune yazmamak icin guncelleme yapilmadi.'};
 if(running&&portHolder==='other')return {action:'stop',reason:'PORT_BUSY',message:'127.0.0.1:18787 portunu Hafize yardimcisi olmayan baska bir program kullaniyor; guncelleme yapilmadi. O programi kapatin (veya bilgisayari yeniden baslatin), sonra bu komutu tekrar calistirin.'};
 if(running)return {action:'stop',reason:'RUNNING',message:'Calisan yardimciyi kapatin: acik olan "local-companion" penceresinde Ctrl+C\'ye basin (pencere bulunamazsa bilgisayari yeniden baslatin), sonra bu komutu tekrar calistirin. Guncelleme yapilmadi; calisan yardimci kendiliginden kapatilmaz.'};
 if(remote!==expected)return {action:'stop',reason:'NOT_RELEASED',message:'GitHub ve canli Hafize ayni yardimci kodunu gostermiyor (yeni surum henuz yayinda degil olabilir); guncelleme yapilmadi.'};
 return {action:'update',reason:'BEHIND',message:'Yeni yardimci kodu indiriliyor.'};
}
