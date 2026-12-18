import {describe,it,expect} from 'vitest';
import {nightlyCheckRows,runtimeIntelligenceRows} from './runtime-intelligence-display.ts';
describe('owner runtime metrics',()=>{
 it('separates local deferrals from provider rejection and reports quota honestly',()=>{const rows=runtimeIntelligenceRows({providerPressure:{foregroundStreams:2,throttles:1,attempts:8},labPressure:{deferred:5,backgroundPausedMs:0},storagePressure:{reason:'quota',pausedMs:3600000,blocked:12},verifiedAgentModels:['a'],requestsRemaining:6});const byLabel=Object.fromEntries(rows.map(r=>[r.label,r.value]));expect(byLabel['NVIDIA aktif yanıt akışı']).toBe('2');expect(byLabel['Yerel laboratuvar ertelemesi']).toBe('5');expect(byLabel['Upstash gözlemi']).toBe('Sağlayıcı kotası dolu');expect(byLabel['Upstash yeniden deneme']).toBe('3600 sn');});
 it('never renders arbitrary error text or turns missing metrics into success',()=>{const rows=runtimeIntelligenceRows({storagePressure:{reason:'private token',attempts:0},providerPressure:{attempts:-1}});expect(JSON.stringify(rows)).not.toContain('private token');expect(rows.find(x=>x.label==='Upstash gözlemi')?.value).toBe('Doğrulanmadı');expect(rows.find(x=>x.label==='NVIDIA gerçek istek denemesi')?.value).toBe('—');});
});
describe('owner Upstash daily meter',()=>{
 it('shows today\'s commands against the budget and the largest source with fixed labels only',()=>{
  const rows=runtimeIntelligenceRows({storagePressure:{reason:null,attempts:3,daily:{commands:9600,budget:12000,overBudget:false,bySource:{avatar:5000,schedules:4600}}}});
  expect(rows.find(x=>x.label==='Upstash bugünkü komut (bu çalışma)')?.value).toBe('9.600 / 12.000 (%80)');
  expect(rows.find(x=>x.label==='En çok Upstash kullanan')?.value).toBe('Avatar ayarı · 5.000');
  const over=runtimeIntelligenceRows({storagePressure:{daily:{commands:12500,budget:12000,overBudget:true,bySource:{'<script>':1}}}});
  expect(over.find(x=>x.label==='Upstash bugünkü komut (bu çalışma)')?.value).toContain('arka plan durdu');
  expect(JSON.stringify(over)).not.toContain('<script>');
  expect(runtimeIntelligenceRows({}).find(x=>x.label==='Upstash bugünkü komut (bu çalışma)')?.value).toBe('—');
 });
});

describe('encrypted backup proof row',()=>{
 const row=(v:unknown)=>runtimeIntelligenceRows({backupVerification:v}).find(r=>r.label==='Şifreli hafıza yedeği')!.value;
 it('says verified only when a copy was read back and matched',()=>{
  expect(row({state:'verified',at:'2027-01-01T09:00:00.000Z',restoredAtBoot:true})).toBe('Doğrulandı · '+new Date('2027-01-01T09:00:00.000Z').toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'})+' · açılışta geri yüklendi');
  expect(row({state:'never',restoredAtBoot:false})).toBe('Henüz yükleme yok');
  expect(row(null)).toBe('—');
 });
 it('names problems with fixed words, never the raw code',()=>{
  expect(row({state:'unreadable',code:'UPSTASH_BACKUP_UNAVAILABLE'})).toBe('Sorun: Upstash erişilemedi');
  expect(row({state:'mismatch',code:'<script>'})).toBe('Sorun: Doğrulanamadı');
 });
});

describe('backup upload and copy health rows',()=>{
 const rows=(v:unknown)=>Object.fromEntries(runtimeIntelligenceRows({backupHealth:v}).map(r=>[r.label,r.value]));
 it('shows a failed upload and each copy with fixed words',()=>{
  const r=rows({lastError:'BACKUP_GITHUB_REPO_NOT_PRIVATE',lastUploadAt:null,redactedSecrets:2,replicas:[{kind:'github',state:'failed',code:'BACKUP_GITHUB_REPO_NOT_PRIVATE',at:'2026-12-14T10:00:00Z',lastOkAt:null},{kind:'upstash',state:'waiting',code:'UPSTASH_BACKUP_UNAVAILABLE'},{kind:'<b>',state:'ok'}]});
  expect(r['Son yedek yüklemesi']).toBe('Sorun: Yedek deposu gizli değil, yükleme durduruldu');
  expect(r['GitHub yedeği']).toBe('Sorun: Yedek deposu gizli değil, yükleme durduruldu');
  expect(r['Upstash yedeği']).toBe('Bekliyor: önce eski kopya karşılaştırılacak (Upstash erişilemedi)');
  expect(r['Yedekten çıkarılan gizli değer']).toBe('2');
  expect(JSON.stringify(r)).not.toContain('<b>');
 });
 it('shows the last success, the last check and the next check with fixed words',()=>{
  const at='2026-12-15T13:10:00.000Z',next='2026-12-15T13:20:00.000Z',t=(v:string)=>new Date(v).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'});
  const r=rows({lastError:null,lastUploadAt:null,lastSuccessAt:'2026-12-15T12:00:00.000Z',lastCheckAt:at,lastCheckOutcome:'empty',nextCheckAt:next});
  expect(r['Son başarılı yedek']).toBe(t('2026-12-15T12:00:00.000Z'));
  expect(r['Son yedek kontrolü']).toBe(t(at)+' · Yedeklenecek kayıt yok, yükleme yapılmadı');
  expect(r['Sonraki yedek kontrolü']).toBe(t(next)+' · değişiklik varsa yüklenir (sunucu uyurken uyanınca)');
  const fresh=rows({lastError:null,lastUploadAt:null,lastSuccessAt:null,lastCheckAt:null,lastCheckOutcome:'<x>',nextCheckAt:null});
  expect(fresh['Son başarılı yedek']).toBe('Henüz yok');expect(fresh['Son yedek kontrolü']).toBeUndefined();expect(fresh['Sonraki yedek kontrolü']).toBe('Açılıştan sonra ilk kontrol bekleniyor');
 });
 it('adds nothing when the server sends no health',()=>{expect(rows(null)['Son yedek yüklemesi']).toBeUndefined();expect(rows({lastError:null,lastUploadAt:null})['Son yedek yüklemesi']).toBe('Henüz yükleme yok');});
});

describe('rule wake catch-up row',()=>{
 const row=(v:unknown)=>runtimeIntelligenceRows({ruleWake:v}).find(r=>r.label==='Zamanlanmış kural telafisi')?.value;
 it('shows counts after a wake and says when it waits for the backup',()=>{
  expect(row({lastWakeAt:'2026-12-14T08:00:00Z',caughtUp:2,missed:1,pending:true,waitingForRestore:false})).toBe('Son uyanma '+new Date('2026-12-14T08:00:00Z').toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'})+' · telafi edilen 2 · kaçırılan 1 · sırada bekleyen var');
  expect(row({lastWakeAt:'2026-12-14T08:00:00Z',waitingForRestore:true})).toBe('Yedek birleştirilmesi bekleniyor');
  expect(row(null)).toBeUndefined();
 });
});

it('reports the actual native maintenance result only when present', () => {
 const row=(nativeNightly:unknown)=>runtimeIntelligenceRows({nativeNightly}).find(item=>item.label==='Hafize yerleşik gece bakımı')?.value;
 expect(row(null)).toContain('Henüz');
 expect(row({scheduledAt:Date.UTC(2026,11,14,1),ranAt:Date.UTC(2026,11,14,3),experts:45,failedExperts:1})).toMatch(/04:00.*06:00.*45 uzman.*1 başarısız/);
});

describe('modelAccessRows',()=>{
 it('lists measured models with fixed labels and drops unsafe ids',async()=>{
  const {modelAccessRows,modelAccessError}=await import('./runtime-intelligence-display.ts');
  const rows=modelAccessRows({results:[
   {model:'nvidia/nemotron-ultra',status:'passed',tools:true,toolProbeStatus:'passed',chatLatencyMs:1234,testedAt:'2026-12-15T10:00:00Z'},
   {model:'z-ai/glm-flash',status:'quota',tools:false,toolProbeStatus:'not_run',chatLatencyMs:null},
   {model:'<img src=x>',status:'passed'},
   {model:'a/b',status:'weird-provider-text'}
  ],pendingModels:['x/y','z/w'],requestsRemaining:8});
  expect(rows[0]!.label).toBe('nvidia/nemotron-ultra');
  expect(rows[0]!.value).toMatch(/^Erişilebilir · araç çağrısı var · 1,2 sn/);
  expect(rows[1]!.value).toBe('Kota dolu');
  expect(rows.some(r=>r.label.includes('<'))).toBe(false);
  expect(rows.find(r=>r.label==='a/b')!.value).toBe('Bilinmiyor');
  expect(rows.at(-2)).toEqual({label:'Henüz ölçülmeyen model',value:'2'});
  expect(rows.at(-1)!.value).toBe('8');
  expect(modelAccessError('MODEL_LAB_BUDGET')).toMatch(/10 dakika/);
  expect(modelAccessError('provider said <b>x</b>')).toBe('Ölçüm tamamlanamadı.');
 });
});

describe('nightly health rows', () => {
  it('shows counts and states that nothing was deleted', () => {
    const rows = nightlyCheckRows({ checks: { integrity: 'ok', memoryNotes: 12, memoryDuplicates: 2, memoryUnreadable: -1, memoryUnchanged180d: 3, backupAgeHours: 30, backupHeld: 4, schedulesDegraded: true, unreadResults30d: 0 } });
    const text = rows.map((r) => r.label + ': ' + r.value).join('\n');
    expect(text).toContain('Sorun bulunmadı');
    expect(text).toContain('aynı metinli 2 · çözülemeyen okunamadı');
    expect(text).toContain('hiçbiri silinmedi');
    expect(text).toContain('30 saat önce (24 saati geçti) · karar bekleyen eski kayıt 4');
    expect(text).toContain('Erişilemiyor');
    expect(nightlyCheckRows({ scheduledAt: 1 })).toEqual([]);
  });
});

it('separates failed, missing, late and invalid maintenance from verified integrity',()=>{
 const row=(nativeNightly:unknown)=>runtimeIntelligenceRows({nativeNightly}).find(r=>r.label==='Hafize yerleşik gece bakımı')?.value;
 const scheduledAt=Date.UTC(2020,0,1,1);
 const base={scheduledAt,ranAt:scheduledAt+120000,experts:45,failedExperts:0};
 expect(row(base)).toMatch(/eksik.*2 dk gecikme.*doğrulanamadı/);
 expect(row({...base,checks:{integrity:'failed'}})).toContain('bütünlük sorunu');
 expect(row({...base,checks:{integrity:'ok'}})).toContain('doğrulandı');
 expect(row({...base,ranAt:scheduledAt-1})).toContain('Geçersiz');
 const detail=nightlyCheckRows({checks:{integrity:'ok',backupAgeHours:-1,backupHeld:2}}).map(r=>r.value).join(' ');
 expect(detail).toContain('karar bekleyen eski kayıt 2');
 expect(detail).toContain('Durum bilinmiyor');
});

it('distinguishes new local daily and monthly estimates from provider billing and supports the previous status contract',()=>{
 const rows=runtimeIntelligenceRows({storagePressure:{daily:{commands:90,budget:100,overBudget:false,persistence:'same-disk'},monthly:{commands:380000,budget:380000,overBudget:true,persistence:'same-disk'}}});
 expect(rows.find(x=>x.label==='Upstash bugün (yerel deneme sayısı)')?.value).toContain('aynı disk kaydı');
 expect(rows.find(x=>x.label==='Upstash bu ay (yerel arka plan sınırı)')?.value).toContain('arka plan durdu');
 const failure=runtimeIntelligenceRows({storagePressure:{daily:{commands:2,budget:100,overBudget:true,persistence:'unavailable'}}});
 expect(failure.find(x=>x.label==='Upstash bugün (yerel deneme sayısı)')?.value).toContain('kayıt doğrulanamadı');
});

it('projects the month-end Upstash count from the month so far and says when it is only a lower bound',async()=>{
 const {upstashForecast}=await import('./runtime-intelligence-display.ts');
 expect(upstashForecast({day:'2026-12-10'},{month:'2026-12',commands:100000,budget:380000,persistence:'same-disk'})).toEqual({projected:310000,budget:380000,overBudget:false,lowerBound:false});
 expect(upstashForecast({day:'2026-02-14'},{month:'2026-02',commands:200000,budget:380000,persistence:'process'})).toEqual({projected:400000,budget:380000,overBudget:true,lowerBound:true});
 expect(upstashForecast({day:'2026-12-10'},{month:'2026-11',commands:1,budget:380000})).toBeNull();
 expect(upstashForecast({day:'2026-12-10'},{month:'2026-12',commands:1,budget:380000,persistence:'unavailable'})).toBeNull();
 expect(upstashForecast({day:'2026-13-40'},{month:'2026-13',commands:1,budget:380000})).toBeNull();
 const rows=runtimeIntelligenceRows({storagePressure:{daily:{day:'2026-12-10',commands:900,budget:12000,bySource:{accounts:600,schedules:250,'<b>':50}},monthly:{month:'2026-12',commands:300000,budget:380000,persistence:'process'}}});
 const forecast=rows.find(x=>x.label.startsWith('Upstash ay sonu tahmini'))?.value??'';
 expect(forecast).toContain('en az');
 expect(forecast).toContain('ay bitmeden durur');
 expect(forecast).toContain('500.000');
 expect(rows.find(x=>x.label==='Upstash bugün kaynaklara göre')?.value).toBe('Hesap ve denetim 600 · Zamanlanmış görevler 250 · Diğer 50');
 expect(runtimeIntelligenceRows({storagePressure:{daily:{commands:1,budget:10,bySource:{chat:1}}}}).some(x=>x.label==='Upstash bugün kaynaklara göre')).toBe(false);
});

describe('browserWorkerRows',()=>{
 it('shows both commits and whether they match',async()=>{
  const {browserWorkerRows}=await import('./runtime-intelligence-display.ts');
  const app='1'.repeat(40),old='2'.repeat(40);
  const same=browserWorkerRows({app,sameCommit:true,worker:{configured:true,reachable:true,ok:true,ms:1234,protocol:2,commit:app}});
  expect(same.map(r=>r.value)).toEqual(['Çalışıyor · 1,2 sn','1111111','1111111','Aynı commit','2']);
  const behind=browserWorkerRows({app,sameCommit:false,worker:{configured:true,reachable:true,ok:true,protocol:2,commit:old}});
  expect(behind[3].value).toMatch(/Farklı commit/);
  const legacy=browserWorkerRows({app,worker:{configured:true,reachable:true,ok:true,protocol:2,commit:null}});
  expect(legacy[1].value).toMatch(/eski dağıtım/);
 });
 it('goes by the worker code hash when the worker reports one',async()=>{
  const {browserWorkerRows}=await import('./runtime-intelligence-display.ts');
  const app='1'.repeat(40),old='2'.repeat(40);
  const w={configured:true,reachable:true,ok:true,protocol:2,commit:old,source:'sha256:0123456789abcdef'};
  expect(browserWorkerRows({app,sameCommit:false,sourceMatch:true,worker:w})[3].value).toMatch(/yeniden dağıtım gerekmez/);
  expect(browserWorkerRows({app,sameCommit:false,sourceMatch:false,worker:w})[3].value).toMatch(/İşçi kodu eski/);
  expect(browserWorkerRows({app,sameCommit:false,sourceMatch:null,worker:w})[3].value).toMatch(/Farklı commit/);
 });
 it('says plainly when the worker is missing or unreachable',async()=>{
  const {browserWorkerRows}=await import('./runtime-intelligence-display.ts');
  expect(browserWorkerRows({worker:{configured:false,reachable:false}})).toEqual([{label:'Bulut tarayıcı işçisi',value:'Bu sunucuda yapılandırılmamış'}]);
  expect(browserWorkerRows({worker:{configured:true,reachable:false,ms:70000}})[0].value).toBe('Ulaşılamadı · 70 sn');
  expect(browserWorkerRows(null)[0].value).toMatch(/yapılandırılmamış/);
 });
});
