/** Fixed labels only. Do not render arbitrary provider strings or infer health from configuration. */
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?Math.floor(v).toLocaleString('tr-TR'):'—';
const duration=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?(v===0?'Yok':Math.ceil(v/1000)+' sn'):'—';
const SOURCES:Record<string,string>={schedules:'Zamanlanmış görevler','proactive-watches':'Proaktif izlemeler',avatar:'Avatar ayarı',accounts:'Hesap ve denetim',chat:'Sohbet eşitleme',agent:'Ajan günlüğü',media:'Görseller',documents:'Belgeler','connector-owner':'Bağlayıcı sahipliği',other:'Diğer'};
function upstashDaily(input:unknown){
 const d=object(input);if(typeof d.commands!=='number'||typeof d.budget!=='number'||d.budget<=0)return '—';
 const pct=Math.min(999,Math.round(d.commands/d.budget*100));
 return number(d.commands)+' / '+number(d.budget)+' (%'+pct+(d.overBudget===true?', arka plan durdu':'')+')'+(d.persistence==='same-disk'?' · aynı disk kaydı':d.persistence==='unavailable'?' · kayıt doğrulanamadı':d.persistence==='process'?' · süreç sayacı':'');
}
function topSource(input:unknown){
 const rows=Object.entries(object(object(input).bySource)).filter((r):r is [string,number]=>typeof r[1]==='number'&&r[1]>0).sort((a,b)=>b[1]-a[1]);
 if(!rows.length)return '—';const [key,count]=rows[0]!;return (SOURCES[key]??'Diğer')+' · '+number(count);
}
/** Upstash's free plan allows 500,000 commands a month. The local count is dispatch attempts on this
 * server, not the provider's bill, and a restart on a disk that does not persist starts it again, so
 * the month-end figure is a lower bound from the month's average so far. */
export const UPSTASH_FREE_MONTHLY_COMMANDS=500_000;
export function upstashForecast(daily:unknown,monthly:unknown):{projected:number;budget:number;overBudget:boolean;lowerBound:boolean}|null{
 const d=object(daily),m=object(monthly);
 if(typeof d.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d.day)||typeof m.month!=='string'||d.day.slice(0,7)!==m.month)return null;
 if(typeof m.commands!=='number'||!Number.isFinite(m.commands)||m.commands<0||typeof m.budget!=='number'||!(m.budget>0))return null;
 if(m.persistence==='unavailable')return null;
 const [y,mo,day]=d.day.split('-').map(Number) as [number,number,number];
 const days=new Date(Date.UTC(y,mo,0)).getUTCDate();
 if(!(day>=1&&day<=days))return null;
 const projected=Math.round(m.commands/day*days);
 return {projected,budget:m.budget,overBudget:projected>=m.budget,lowerBound:m.persistence!=='same-disk'};
}
function forecastLabel(daily:unknown,monthly:unknown){
 const f=upstashForecast(daily,monthly);if(!f)return '—';
 const pct=Math.min(999,Math.round(f.projected/f.budget*100));
 return (f.lowerBound?'en az ≈ ':'≈ ')+number(f.projected)+' / '+number(f.budget)+' (%'+pct+')'+(f.overBudget?' · arka plan ay bitmeden durur':'')+' · ücretsiz plan '+number(UPSTASH_FREE_MONTHLY_COMMANDS);
}
function sourceBreakdown(input:unknown){
 const rows=Object.entries(object(object(input).bySource)).filter((r):r is [string,number]=>typeof r[1]==='number'&&r[1]>0).sort((a,b)=>b[1]-a[1]);
 if(rows.length<2)return null;
 return rows.slice(0,5).map(([k,c])=>(SOURCES[k]??'Diğer')+' '+number(c)).join(' · ')+(rows.length>5?' · +'+(rows.length-5):'');
}
const BACKUP_CODES:Record<string,string>={UPSTASH_BACKUP_UNAVAILABLE:'Upstash erişilemedi',BACKUP_NOT_FOUND:'Kopya yok',BACKUP_FORMAT_INVALID:'Kopya bozuk',BACKUP_DECRYPT_FAILED:'Şifre çözülemedi',BACKUP_CONTENT_MISMATCH:'İçerik gönderilenle aynı değil',
 BACKUP_TOO_LARGE:'Kopya hedef için çok büyük',BACKUP_GITHUB_UNAVAILABLE:'GitHub erişilemedi',BACKUP_GITHUB_RATE_LIMITED:'GitHub istek sınırı',BACKUP_GITHUB_AUTH:'GitHub anahtarı reddedildi veya yazma izni yok',
 BACKUP_GITHUB_REPO_NOT_FOUND:'Yedek deposu bulunamadı',BACKUP_GITHUB_REPO_NOT_PRIVATE:'Yedek deposu gizli değil, yükleme durduruldu',BACKUP_GITHUB_REPO_IS_SOURCE:'Yedek deposu kaynak kod deposu olamaz',
 BACKUP_GITHUB_TOKEN_TOO_BROAD:'Klasik anahtar kullanılamaz: yalnız bu depo için ince ayarlı anahtar gerekli',BACKUP_GITHUB_TOKEN_SHARED:'Yedek için ayrı anahtar gerekli',BACKUP_GITHUB_REPO_EMPTY:'Yedek deposu boş: README ile başlatın',
 BACKUP_GITHUB_WRITE_FAILED:'GitHub yazma işlemi başarısız',BACKUP_RECONCILE_PENDING:'Önce eski kopya karşılaştırılacak',BACKUP_QUARANTINE_FULL:'Bekletme alanı dolu; eski kopyaya yazılmıyor',BACKUP_RESTORE_FAILED:'Geri yükleme başarısız',BACKUP_FAILED:'Yükleme başarısız'};
const CHECK_OUTCOMES:Record<string,string>={uploaded:'Yüklendi',unchanged:'Değişiklik yok',empty:'Yedeklenecek kayıt yok, yükleme yapılmadı',too_soon:'Az önce yüklendi',failed:'Başarısız'};
const REPLICA_LABELS:Record<string,string>={github:'GitHub yedeği',upstash:'Upstash yedeği'};
const when=(v:unknown)=>typeof v==='string'&&!Number.isNaN(Date.parse(v))?new Date(v).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'}):'';
const problem=(code:unknown)=>'Sorun: '+(typeof code==='string'&&Object.hasOwn(BACKUP_CODES,code)?BACKUP_CODES[code]:'Doğrulanamadı');
/** Upload state and one row per copy, so a failed backup is visible instead of silent. */
export function backupHealthRows(input:unknown):{label:string;value:string}[]{
 const h=object(input);if(!Object.keys(h).length)return [];
 const rows=[{label:'Son yedek yüklemesi',value:h.lastError?problem(h.lastError):when(h.lastUploadAt)?'Başarılı · '+when(h.lastUploadAt):'Henüz yükleme yok'}];
 if('lastSuccessAt' in h)rows.push({label:'Son başarılı yedek',value:when(h.lastSuccessAt)||'Henüz yok'});
 if(typeof h.lastCheckOutcome==='string'&&Object.hasOwn(CHECK_OUTCOMES,h.lastCheckOutcome)&&when(h.lastCheckAt))rows.push({label:'Son yedek kontrolü',value:when(h.lastCheckAt)+' · '+CHECK_OUTCOMES[h.lastCheckOutcome]});
 if('nextCheckAt' in h)rows.push({label:'Sonraki yedek kontrolü',value:when(h.nextCheckAt)?when(h.nextCheckAt)+' · değişiklik varsa yüklenir (sunucu uyurken uyanınca)':'Açılıştan sonra ilk kontrol bekleniyor'});
 for(const r of Array.isArray(h.replicas)?h.replicas:[]){const x=object(r);const label=typeof x.kind==='string'&&Object.hasOwn(REPLICA_LABELS,x.kind)?REPLICA_LABELS[x.kind]!:null;if(!label)continue;
  const value=x.state==='ok'?'Çalışıyor'+(when(x.at)?' · '+when(x.at):''):x.state==='failed'?problem(x.code)+(when(x.lastOkAt)?' · son başarılı '+when(x.lastOkAt):''):x.state==='waiting'?'Bekliyor: önce eski kopya karşılaştırılacak'+(typeof x.code==='string'&&x.code!=='BACKUP_RECONCILE_PENDING'&&Object.hasOwn(BACKUP_CODES,x.code)?' ('+BACKUP_CODES[x.code]+')':''):'Henüz denenmedi';
  rows.push({label,value});}
 if(typeof h.redactedSecrets==='number'&&h.redactedSecrets>0)rows.push({label:'Yedekten çıkarılan gizli değer',value:number(h.redactedSecrets)});
 rows.push(...reconcileRows(h.reconcile));
 return rows;
}
const KIND_LABELS:Record<string,string>={memory:'Notlar',rule:'Kurallar ve zamanlanmış görevler',task_result:'Görev sonuçları'};
const SOURCE_LABELS:Record<string,string>={upstash:'Upstash',github:'GitHub',folder:'klasör',webdav:'WebDAV'};
/** Second-copy reconciliation: what an older copy held and what became of it. Counts only, never text. */
export function reconcileRows(input:unknown):{label:string;value:string}[]{
 const r=object(input);if(!Object.keys(r).length)return [];
 const last=object(r.last);const held=object(r.held);
 const rows:{label:string;value:string}[]=[];
 const source=typeof last.source==='string'&&Object.hasOwn(SOURCE_LABELS,last.source)?SOURCE_LABELS[last.source]:'';
 rows.push({label:'Eski kopya karşılaştırması',value:when(last.at)?when(last.at)+(source?' · '+source:'')+(when(last.snapshotCreatedAt)?' · kopya tarihi '+when(last.snapshotCreatedAt):''):'Henüz çalışmadı; Upstash okunabilir olunca kendiliğinden çalışır'});
 const kinds=object(last.kinds);
 for(const kind of Object.keys(KIND_LABELS)){const k=object(kinds[kind]);if(!Object.keys(k).length)continue;
  const n=(key:string)=>typeof k[key]==='number'?k[key] as number:0;
  const parts=['karşılaştırılan '+number(n('compared')),'zaten var '+number(n('present')),'tekrar '+number(n('duplicate')),'silinmiş, geri yüklenmedi '+number(n('deleted')),'bekletilen '+number(n('recoverable')+n('unverified')+n('newer'))];
  if(n('notHeldFull'))parts.push('alan dolu olduğu için bekletilemeyen '+number(n('notHeldFull')));
  rows.push({label:KIND_LABELS[kind]!,value:parts.join(' · ')});}
 const dm=object(last.deletionMarks);if(typeof dm.keptLocal==='number'&&dm.keptLocal>0)rows.push({label:'Eski kopyadaki silme işaretleri',value:number(dm.marked)+' işaret alındı · etkin '+number(dm.keptLocal)+' kayıt korundu'});
 let recoverable=0,unverified=0,newer=0;for(const v of Object.values(held)){const x=object(v);recoverable+=typeof x.recoverable==='number'?x.recoverable:0;unverified+=typeof x.unverified==='number'?x.unverified:0;newer+=typeof x.newer==='number'?x.newer:0;}
 rows.push({label:'Bekletilen kayıtlar',value:recoverable+unverified+newer?'güvenle kurtarılabilir '+number(recoverable)+' · silinip silinmediği doğrulanamayan '+number(unverified)+' · etkin kayıttan daha yeni '+number(newer)+' (hiçbiri kendiliğinden geri yüklenmez)':'Yok'});
 return rows;
}
/** Encrypted memory backup proof: read back, decrypted and compared, or merged back at start-up. */
function backupProof(input:unknown){
 const v=object(input);const at=typeof v.at==='string'&&!Number.isNaN(Date.parse(v.at))?new Date(v.at).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'}):'';
 const boot=v.restoredAtBoot===true?' · açılışta geri yüklendi':'';
 if(v.state==='verified')return 'Doğrulandı'+(at?' · '+at:'')+boot;
 if(v.state==='mismatch'||v.state==='unreadable')return 'Sorun: '+(typeof v.code==='string'&&Object.hasOwn(BACKUP_CODES,v.code)?BACKUP_CODES[v.code]:'Doğrulanamadı')+(at?' · '+at:'');
 if(v.state==='never')return 'Henüz yükleme yok'+boot;
 return '—';
}
/** Wake catch-up of scheduled rules (Render Free sleeps): fixed words, counts only. */
export function ruleWakeRow(input:unknown):{label:string;value:string}[]{
 const w=object(input);if(!Object.keys(w).length)return [];
 const at=when(w.lastWakeAt);
 const value=w.waitingForRestore===true?'Yedek birleştirilmesi bekleniyor':!at?'Henüz uyanma yok':'Son uyanma '+at+' · telafi edilen '+number(w.caughtUp)+' · kaçırılan '+number(w.missed)+(w.pending===true?' · sırada bekleyen var':'');
 return [{label:'Zamanlanmış kural telafisi',value}];
}
export function nativeNightlyLabel(input:unknown):string {
 const r=object(input);
 if(typeof r.ranAt!=='number'||typeof r.scheduledAt!=='number'||!Number.isFinite(new Date(r.ranAt).getTime())||!Number.isFinite(new Date(r.scheduledAt).getTime()))return 'Henüz doğrulanmış kayıt yok';
 if (r.ranAt < r.scheduledAt || r.ranAt >= r.scheduledAt+86_400_000 || r.scheduledAt % 86_400_000 !== 3_600_000 ||
     !Number.isSafeInteger(r.experts) || !Number.isSafeInteger(r.failedExperts) || Number(r.experts)<1 ||
     Number(r.failedExperts)<0 || Number(r.failedExperts)>Number(r.experts)) return 'Geçersiz bakım kaydı';
 const checks=object(r.checks);
 const integrity=checks.integrity==='ok'?'SQLite bütünlüğü doğrulandı':checks.integrity==='failed'?'SQLite bütünlük sorunu':'Bütünlük doğrulanamadı';
 const minutes=Math.floor((r.ranAt-r.scheduledAt)/60_000);
 const overdue=Date.now()>=r.scheduledAt+86_400_000;
 return (overdue?'Son 04.00 kaydı eksik · Önceki kayıt · ':'')+'Plan '+when(new Date(r.scheduledAt).toISOString())+' · Gerçekleşen '+when(new Date(r.ranAt).toISOString())+
   (minutes?' · '+number(minutes)+' dk gecikme':'')+' · '+number(r.experts)+' uzman denetlendi · '+number(r.failedExperts)+' başarısız · '+integrity;
}
/** Rows for the nightly health counts; -1 means the value could not be read that night. */
export function nightlyCheckRows(input:unknown):{label:string;value:string}[]{
 const c=object(object(input).checks);
 if(c.integrity!=='ok'&&c.integrity!=='failed')return [];
 const n=(v:unknown)=>typeof v==='number'&&v>=0?number(v):'okunamadı';
 const backup=(c.backupAgeHours===-1?'Son başarılı kopyanın zamanı bilinmiyor':(typeof c.backupAgeHours==='number'&&c.backupAgeHours>24?'son başarılı kopya '+number(c.backupAgeHours)+' saat önce (24 saati geçti)':'son başarılı kopya '+n(c.backupAgeHours)+' saat önce'))+(typeof c.backupHeld==='number'&&c.backupHeld>0?' · karar bekleyen eski kayıt '+number(c.backupHeld):'');
 return [
  {label:'Gece denetimi: veritabanı bütünlüğü',value:c.integrity==='ok'?'Sorun bulunmadı':'Sorun bulundu; veri değiştirilmedi, inceleme gerekli'},
  {label:'Gece denetimi: hafıza',value:n(c.memoryNotes)+' not · aynı metinli '+n(c.memoryDuplicates)+' · çözülemeyen '+n(c.memoryUnreadable)+' · 180 gündür değişmeyen '+n(c.memoryUnchanged180d)+' (hiçbiri silinmedi)'},
  {label:'Gece denetimi: yedek',value:backup},
  {label:'Gece denetimi: zamanlanmış görev deposu',value:c.schedulesDegraded===true?'Erişilemiyor, yeni görev kaydedilmez':c.schedulesDegraded===false?'Erişilebilir':'Durum bilinmiyor'},
  {label:'Gece denetimi: okunmamış eski görev sonucu',value:n(c.unreadResults30d)+' (30 günden eski)'},
 ];
}
export function runtimeIntelligenceRows(input:unknown):{label:string;value:string}[]{
 const d=object(input),p=object(d.providerPressure),lab=object(d.labPressure),s=object(d.storagePressure),w=object(d.scopedWorker);
 const reasons:Record<string,string>={quota:'Sağlayıcı kotası dolu',auth:'Kimlik doğrulama reddi',rate_limit:'İstek sınırı'};
 const storage=typeof s.reason==='string'&&Object.hasOwn(reasons,s.reason)?reasons[s.reason]!:s.reason===null&&typeof s.attempts==='number'&&s.attempts>0?'Bekleme kaydı yok — erişim garantisi değil':'Doğrulanmadı';
 const verified=Array.isArray(d.verifiedAgentModels)?number(d.verifiedAgentModels.length):'—';
 return [
 ...(d.nativeNightly!==undefined?[{label:'Hafize yerleşik gece bakımı',value:nativeNightlyLabel(d.nativeNightly)},...nightlyCheckRows(d.nativeNightly)]:[]),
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
 {label:object(s.daily).persistence?'Upstash bugün (yerel deneme sayısı)':'Upstash bugünkü komut (bu çalışma)',value:upstashDaily(s.daily)},
 ...(s.monthly?[{label:'Upstash bu ay (yerel arka plan sınırı)',value:upstashDaily(s.monthly)}]:[]),
 {label:'En çok Upstash kullanan',value:topSource(s.daily)},
 ...(s.monthly?[{label:'Upstash ay sonu tahmini (bu ayın ortalamasıyla)',value:forecastLabel(s.daily,s.monthly)}]:[]),
 ...(sourceBreakdown(s.daily)?[{label:'Upstash bugün kaynaklara göre',value:sourceBreakdown(s.daily)!}]:[]),
 {label:'Ajan görev kurtarma beklemesi',value:duration(w.retryInMs)},
 {label:'Şifreli hafıza yedeği',value:backupProof(d.backupVerification)},
 ...backupHealthRows(d.backupHealth),
 ...ruleWakeRow(d.ruleWake)
 ];
}

const MODEL_ID=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,150}$/;
const PROBE_STATUS:Record<string,string>={passed:'Erişilebilir',failed:'Başarısız',timeout:'Zaman aşımı',rate_limited:'Hız sınırı',quota:'Kota dolu',auth_rejected:'Anahtar reddedildi',unavailable:'Bu anahtarla erişilemiyor',invalid_response:'Geçersiz yanıt'};
/** One row per model the owner's bounded access check measured on the live server.
 * Model ids are shown only when they look like provider/model ids; statuses use fixed labels. */
export function modelAccessRows(input:unknown):{label:string;value:string}[]{
 const d=object(input);const rows:{label:string;value:string}[]=[];
 for(const r of Array.isArray(d.results)?d.results.slice(0,40):[]){
  const x=object(r);if(typeof x.model!=='string'||!MODEL_ID.test(x.model))continue;
  const status=typeof x.status==='string'&&Object.hasOwn(PROBE_STATUS,x.status)?PROBE_STATUS[x.status]!:'Bilinmiyor';
  const tools=x.status!=='passed'?'':x.tools===true?' · araç çağrısı var':x.toolProbeStatus==='not_run'?' · araç testi yapılmadı':' · araç çağrısı yok';
  const latency=typeof x.chatLatencyMs==='number'&&Number.isFinite(x.chatLatencyMs)&&x.chatLatencyMs>=0?' · '+(Math.round(x.chatLatencyMs/100)/10).toLocaleString('tr-TR')+' sn':'';
  rows.push({label:x.model,value:status+tools+latency+(when(x.testedAt)?' · '+when(x.testedAt):'')});
 }
 const pending=Array.isArray(d.pendingModels)?d.pendingModels.length:0;
 rows.push({label:'Henüz ölçülmeyen model',value:number(pending)});
 rows.push({label:'Bu 10 dakikada kalan test isteği',value:number(d.requestsRemaining)});
 return rows;
}
/** Fixed Turkish messages for the lab's error codes; nothing from the provider is shown. */
export function modelAccessError(code:unknown):string{
 const map:Record<string,string>={MODEL_LAB_BUDGET:'Test bütçesi doldu; 10 dakika sonra tekrar deneyin.',MODEL_LAB_BUSY:'Başka bir ölçüm sürüyor.',MODEL_LAB_PROVIDER_PAUSED:'NVIDIA şu an sınır bildirdi; ölçüm ertelendi.',MODEL_LAB_FOREGROUND_BUSY:'Hafize şu an yanıt üretiyor; biraz sonra deneyin.',MODEL_LAB_OWNER_REQUIRED:'Bu işlem yalnız sahip hesabıyla yapılabilir.',MODEL_LAB_UNAVAILABLE:'Model laboratuvarı bu sunucuda yapılandırılmamış.'};
 return typeof code==='string'&&Object.hasOwn(map,code)?map[code]!:'Ölçüm tamamlanamadı.';
}

/** Rows for the owner's cloud browser worker check: reachability and which commit runs there next to the main app. */
export function browserWorkerRows(body:unknown):{label:string;value:string}[]{
 const b=(body&&typeof body==='object'?body:{}) as {app?:unknown;worker?:Record<string,unknown>;sameCommit?:unknown;sourceMatch?:unknown};
 const w=b.worker&&typeof b.worker==='object'?b.worker:{};
 const short=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{40}$/i.test(v)?v.slice(0,7):'bilinmiyor';
 const secs=(v:unknown)=>String(Math.round(Number(v)/100)/10).replace('.',',');
 if(w.configured!==true)return [{label:'Bulut tarayıcı işçisi',value:'Bu sunucuda yapılandırılmamış'}];
 if(w.reachable!==true)return [{label:'Bulut tarayıcı işçisi',value:'Ulaşılamadı'+(Number.isFinite(w.ms)?' · '+secs(w.ms)+' sn':'')}];
 const commit=short(w.commit);
 return [
  {label:'Bulut tarayıcı işçisi',value:(w.ok===true?'Çalışıyor':'Tarayıcı bulunamadı')+(Number.isFinite(w.ms)?' · '+secs(w.ms)+' sn':'')},
  {label:'İşçi sürümü',value:commit==='bilinmiyor'?'Sürüm bildirmiyor (eski dağıtım)':commit},
  {label:'Ana uygulama sürümü',value:short(b.app)},
  // The file hash decides when the worker reports one: a different commit with the same worker code needs no redeploy.
  {label:'Karşılaştırma',value:b.sourceMatch===true?(b.sameCommit===true?'Aynı commit':'İşçi kodu güncel; yalnız ana uygulama değişmiş, yeniden dağıtım gerekmez'):b.sourceMatch===false?'İşçi kodu eski; Render panelinden yeniden dağıtım gerekir':b.sameCommit===true?'Aynı commit':commit==='bilinmiyor'?'İşçi yeniden dağıtılınca sürüm görünür':'Farklı commit; işçi kodu değiştiyse yeniden dağıtım gerekir'},
  {label:'Protokol',value:Number.isSafeInteger(w.protocol)?String(w.protocol):'bilinmiyor'}
 ];
}
