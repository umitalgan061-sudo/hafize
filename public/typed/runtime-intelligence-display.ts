/** Fixed labels only. Do not render arbitrary provider strings or infer health from configuration. */
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?Math.floor(v).toLocaleString('tr-TR'):'—';
const duration=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?(v===0?'Yok':Math.ceil(v/1000)+' sn'):'—';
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
 {label:'Ajan görev kurtarma beklemesi',value:duration(w.retryInMs)}
 ];
}
