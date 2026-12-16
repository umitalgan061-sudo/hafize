import {describe,expect,it} from 'vitest';
import {proposeSchedule,submitScheduleOffer} from './proactive-schedule-ui.ts';

const now=new Date(2026,11,14,15,0,0);
describe('proactive schedule offer',()=>{
  it('reads Turkish day, part of day and relative times in local time',()=>{
    const tomorrow=proposeSchedule('Yarın sabah 9’da bana kira ödemesini hatırlat',now);
    expect(tomorrow).toMatchObject({when:'2026-12-15 09:00'});
    expect(tomorrow?.task).toBe('Bana kira ödemesini hatırlat');
    expect(proposeSchedule('Bugün akşam 8:30da Render durumunu kontrol et',now)?.when).toBe('2026-12-14 20:30');
    expect(proposeSchedule('Bugün saat 21.15te yeni PR’ları listele',now)?.when).toBe('2026-12-14 21:15');
    expect(proposeSchedule('45 dakika sonra toplantı notlarını özetle',now)?.when).toBe('2026-12-14 15:45');
    expect(proposeSchedule('2 saat sonra hatırlat: ilaç değil, fatura',now)?.when).toBe('2026-12-14 17:00');
  });
  it('offers nothing for outward, sensitive, past, vague or declined requests',()=>{
    expect(proposeSchedule('Yarın 9’da e-posta gönder',now)).toBeNull();
    expect(proposeSchedule('Yarın 10’da faturayı öde ve hatırlat',now)).toBeNull();
    expect(proposeSchedule('Yarın 10’da şifremi hatırlat',now)).toBeNull();
    expect(proposeSchedule('Bugün 9’da kontrol et',now)).toBeNull();
    expect(proposeSchedule('Yarın hatırlat',now)).toBeNull();
    expect(proposeSchedule('Bugün saat 25’te kontrol et',now)).toBeNull();
    expect(proposeSchedule('Yarın 9’da durumu kontrol et ama görev oluşturma',now)).toBeNull();
    expect(proposeSchedule('Merhaba, nasılsın?',now)).toBeNull();
    expect(proposeSchedule('1 dakika sonra hatırlat bana',now)).toBeNull();
  });
  it('reports success only when the server confirms a scheduled entry',async()=>{
    const runAt=new Date(now.getTime()+3_600_000).toISOString();
    const sent:RequestInit[]=[];
    const ok=(async(_p:string,init?:RequestInit)=>{sent.push(init!);return new Response(JSON.stringify({ok:true,schedule:{scheduleId:'s1',status:'scheduled'}}),{status:201});}) as typeof fetch;
    expect(await submitScheduleOffer(ok,{agentId:'hafize',task:'Durumu kontrol et',runAt},now.getTime())).toMatchObject({ok:true,id:'s1'});
    expect(JSON.parse(String(sent[0]!.body))).toEqual({agentId:'hafize',task:'Durumu kontrol et',runAt,maxAttempts:2});
    const full=(async()=>new Response(JSON.stringify({error:'SCHEDULE_CAPACITY_REACHED'}),{status:503})) as typeof fetch;
    expect(await submitScheduleOffer(full,{agentId:'hafize',task:'Durumu kontrol et',runAt},now.getTime())).toEqual({ok:false,text:'Görev kapasitesi dolu. Görev oluşturulmadı.'});
    const odd=(async()=>new Response('{}',{status:200})) as typeof fetch;
    expect((await submitScheduleOffer(odd,{agentId:'hafize',task:'Durumu kontrol et',runAt},now.getTime())).ok).toBe(false);
    const down=(async()=>{throw new Error('offline');}) as typeof fetch;
    expect((await submitScheduleOffer(down,{agentId:'hafize',task:'Durumu kontrol et',runAt},now.getTime())).ok).toBe(false);
    let called=false;const spy=(async()=>{called=true;return new Response('{}');}) as typeof fetch;
    expect((await submitScheduleOffer(spy,{agentId:'',task:'Durumu kontrol et',runAt},now.getTime())).ok).toBe(false);
    expect((await submitScheduleOffer(spy,{agentId:'hafize',task:'Durumu kontrol et',runAt:new Date(now.getTime()-1).toISOString()},now.getTime())).ok).toBe(false);
    expect(called).toBe(false);
  });
});
describe('outward verbs are matched as words',()=>{
  it('rejects pay, delete and remove but not words that only contain them',()=>{
    expect(proposeSchedule('Yarın 10’da faturayı öde',now)).toBeNull();
    expect(proposeSchedule('Yarın 10’da eski kayıtları sil, sonra hatırlat',now)).toBeNull();
    expect(proposeSchedule('Yarın 10’da kaldırım işini hatırlat',now)?.task).toBe('Kaldırım işini hatırlat');
  });
});

it('recognizes late-night and noon times and never rounds relative reminders early',()=>{
 expect(proposeSchedule('Yarın gece 02.30 durumunu kontrol et',now)?.when).toBe('2026-12-15 02:30');
 expect(proposeSchedule('Yarın gece 12 durumu kontrol et',now)?.when).toBe('2026-12-15 00:00');
 expect(proposeSchedule('Yarın gece 11 durumu kontrol et',now)?.when).toBe('2026-12-15 23:00');
 expect(proposeSchedule('Yarın öğle 1 durumu kontrol et',now)?.when).toBe('2026-12-15 13:00');
 expect(proposeSchedule('2 dakika sonra durumu kontrol et',new Date(2026,11,14,15,0,30))?.when).toBe('2026-12-14 15:03');
});

it('keeps an ambiguous write uncertain and blocks unsafe edits before any POST',async()=>{
 const input={agentId:'hafize',task:'Durumu kontrol et',runAt:new Date(now.getTime()+3_600_000).toISOString()};
 let calls=0;
 const lost=async()=>{calls++;throw Error('response lost');};
 expect(await submitScheduleOffer(lost,input,now.getTime())).toMatchObject({ok:false,uncertain:true});
 expect(await submitScheduleOffer(lost,{...input,task:'Durumu kontrol et ve mesaj gönder'},now.getTime())).toMatchObject({ok:false});
 expect(calls).toBe(1);
 for(const data of [{ok:false,schedule:{scheduleId:'s1',status:'scheduled'}},{schedule:{scheduleId:' ',status:'scheduled'}}]){
   expect(await submitScheduleOffer(async()=>Response.json(data),input,now.getTime())).toMatchObject({ok:false,uncertain:true});
 }
});

it('refuses ambiguous or broken times instead of scheduling just the first number',()=>{
 for(const request of ['Yarın 11:5 durumu kontrol et','Yarın 11 veya 12 durumu kontrol et','Yarın 11 ve yarın 16 durumu kontrol et',
   'Yarın 15:30 ve 2 saat sonra durumu kontrol et','-15 dakika sonra haber ver','1234 dakika sonra haber ver','2,25 saat sonra haber ver'])
   expect(proposeSchedule(request,now),request).toBeNull();
});
it('rejects unsafe edits and treats wrong agent, task or timestamp as unconfirmed',async()=>{
 const input={agentId:'hafize',task:'Durumu kontrol et',runAt:new Date(now.getTime()+3_600_000).toISOString()};
 for(const patch of [{agentId:'other'},{task:'Başkası'},{runAt:'bad'}]){
   const api=async()=>Response.json({ok:true,schedule:{...input,...patch,scheduleId:'s1',status:'scheduled'}});
   expect(await submitScheduleOffer(api,input,now.getTime())).toMatchObject({ok:false,uncertain:true});
 }
 let calls=0;
 for(const task of ['Banka havale işlemini hazırla','Uygulamayı çalıştır','Dosyaları silip durumu kontrol et'])
   await submitScheduleOffer(async()=>{calls++;return Response.json({});},{...input,task},now.getTime());
 expect(calls).toBe(0);
});
