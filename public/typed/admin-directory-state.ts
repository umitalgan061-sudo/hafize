/** A directory failure may reveal the independent owner modules only when the
 * authenticated directory endpoint explicitly identifies a storage failure.
 * Session/policy errors, authorization errors and unknown responses fail closed. */
export function directoryOutageMessage(status:number,body:unknown):string|null{
  if(status!==503||!body||typeof body!=='object'||!('error' in body)||body.error!=='DIRECTORY_UNAVAILABLE')return null;
  const reason='reason' in body?body.reason:undefined;
  const detail=reason==='quota'?'Upstash kotası dolu.':reason==='rate_limit'?'Depolama istek sınırına ulaşıldı.':reason==='auth'?'Depolama kimlik doğrulaması başarısız.':'Hesap deposu geçici olarak erişilemiyor.';
  return detail+' Hesaplar ve cihazlar şu anda görüntülenemiyor. Diğer yönetim bölümlerini kullanabilir, kayıtlar için tekrar deneyebilirsin.';
}
