import {describe,it,expect} from 'vitest';
import {runtimeIntelligenceRows} from './runtime-intelligence-display.ts';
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
