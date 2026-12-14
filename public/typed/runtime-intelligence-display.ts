/** Fixed labels only. Do not render arbitrary provider strings or infer health from configuration. */
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?Math.floor(v).toLocaleString('tr-TR'):'—';
const duration=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?(v===0?'Yok':Math.ceil(v/1000)+' sn'):'—';
const SOURCES:Record<string,string>={schedules:'Zamanlanmış görevler','proactive-watches':'Proaktif izlemeler',avatar:'Avatar ayarı',accounts:'Hesap ve denetim',chat:'Sohbet eşitleme',agent:'Ajan günlüğü',media:'Görseller',documents:'Belgeler','connector-owner':'Bağlayıcı sahipliği',other:'Diğer'};
function upstashDaily(input:unknown){
 const d=object(input);if(typeof d.commands!=='number'||typeof d.budget!=='number'||d.budget<=0)return '—';
 const pct=Math.min(999,Math.round(d.commands/d.budget*100));
 return number(d.commands)+' / '+number(d.budget)+' (%'+pct+(d.overBudget===true?', arka plan durdu':'')+')';
}
function topSource(input:unknown){
 const rows=Object.entries(object(object(input).bySource)).filter((r):r is [string,number]=>typeof r[1]==='number'&&r[1]>0).sort((a,b)=>b[1]-a[1]);
 if(!rows.length)return '—';const [key,count]=rows[0]!;return (SOURCES[key]??'Diğer')+' · '+number(count);
}
const BACKUP_CODES:Record<string,string>={UPSTASH_BACKUP_UNAVAILABLE:'Upstash erişilemedi',BACKUP_NOT_FOUND:'Kopya yok',BACKUP_FORMAT_INVALID:'Kopya bozuk',BACKUP_DECRYPT_FAILED:'Şifre çözülemedi',BACKUP_CONTENT_MISMATCH:'İçerik gönderilenle aynı değil'};
/** Encrypted memory backup proof: read back, decrypted and compared, or merged back at start-up. */
function backupProof(input:unknown){
 const v=object(input);const at=typeof v.at==='string'&&!Number.isNaN(Date.parse(v.at))?new Date(v.at).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'}):'';
 const boot=v.restoredAtBoot===true?' · açılışta geri yüklendi':'';
 if(v.state==='verified')return 'Doğrulandı'+(at?' · '+at:'')+boot;
 if(v.state==='mismatch'||v.state==='unreadable')return 'Sorun: '+(typeof v.code==='string'&&Object.hasOwn(BACKUP_CODES,v.code)?BACKUP_CODES[v.code]:'Doğrulanamadı')+(at?' · '+at:'');
 if(v.state==='never')return 'Henüz yükleme yok'+boot;
 return '—';
}
export function runtimeIntelligenceRows(input:unknown):{label:string;value:string}[]{
 const d=object(input),p=object(d.providerPressure),lab=object(d.labPressure),s=object(d.storagePressure),w=object(d.scopedWorker);
 const reasons:Record<string,string>={quota:'Sağlayıcı kotası dolu',auth:'Kimlik doğrulama reddi',rate_limit:'İstek sınırı'};
 const storage=typeof s.reason==='string'&&Object.hasOwn(reasons,s.reason)?reasons[s.reason]!:s.reason===null&&typeof s.attempts==='number'&&s.attempts>0?'Bekleme kaydı yok — erişim garantisi değil':'Doğrulanmadı';
 const verified=Array.isArray(d.verifiedAgentModels)?number(d.verifiedAgentModels.length):'—';
 return [
 {label:'NVIDIA aktif yanıt akışı',value:number(p.foregroundStreams)},
 {label:'NVIDIA gerçek istek denemesi',value:number(p.attempts)},
 {label:'NVIDIA kota / hız / kimlik reddi',value:number(p.throttles)},
 {label:'Yerel laboratuvar ertelemesi',value:number(lab.deferred)},
 {label:'Sentetik test bütçesi (kalan)',value:number(d.requestsRemaining)},
 {label:'Sentetik ajan testinden geçen model',value:verified},
 {label:'Laboratuvar beklemesi',value:duration(lab.backgroundPausedMs)},
 {label:'Upstash gözlemi',value:storage},
 {label:'Upstash yeniden deneme',value:duration(s.pausedMs)},
 {label:'Engellenen gereksiz Upstash isteği',value:number(s.blocked)},
 {label:'Upstash bugünkü komut (bu çalışma)',value:upstashDaily(s.daily)},
 {label:'En çok Upstash kullanan',value:topSource(s.daily)},
 {label:'Ajan görev kurtarma beklemesi',value:duration(w.retryInMs)},
 {label:'Şifreli hafıza yedeği',value:backupProof(d.backupVerification)}
 ];
}
