// What the Windows helper's updater may do, decided from facts alone so it can be tested without git.
// It updates only when GitHub's main and the live Hafize agree on the helper code, the checkout is clean
// on main, and the helper is not running a task.
export function planCompanionUpdate({branch,dirty,running,local,remote,expected}){
 if(!expected)return {action:'stop',reason:'NO_LIVE_VERSION',message:'Canli Hafize surumu okunamadi; guncelleme yapilmadi. Internet baglantisini kontrol edip tekrar deneyin.'};
 if(local===expected)return {action:'none',reason:'CURRENT',message:'Yardimci zaten guncel.'};
 if(branch!=='main')return {action:'stop',reason:'NOT_MAIN',message:`Depo "main" dalinda degil (${branch||'bilinmiyor'}); guncelleme yapilmadi.`};
 if(dirty)return {action:'stop',reason:'LOCAL_CHANGES',message:'Yardimci dosyalarinda yerel degisiklik var; ustune yazmamak icin guncelleme yapilmadi.'};
 if(running)return {action:'stop',reason:'RUNNING',message:'Yardimci su an calisiyor. Once penceresinde Ctrl+C ile kapatin, sonra bu komutu tekrar calistirin.'};
 if(remote!==expected)return {action:'stop',reason:'NOT_RELEASED',message:'GitHub ve canli Hafize ayni yardimci kodunu gostermiyor (yeni surum henuz yayinda degil olabilir); guncelleme yapilmadi.'};
 return {action:'update',reason:'BEHIND',message:'Yeni yardimci kodu indiriliyor.'};
}
