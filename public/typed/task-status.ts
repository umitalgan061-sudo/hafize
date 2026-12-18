/** One Turkish label for a task's state, from the server's lifecycle vocabulary (lib/task-lifecycle.ts).
 * Fixed labels only: a reason the list does not know is shown as a generic one, never as raw text. */
const STATES:Record<string,string>={queued:'Sırada',planning:'Planlanıyor',running:'Çalışıyor',waiting_for_user:'Seni bekliyor',paused:'Duraklatıldı',retrying:'Yeniden deneniyor',completed:'Tamamlandı',failed:'Başarısız',cancelled:'İptal edildi'};
const OLD:Record<string,string>={running:'Çalışıyor',awaiting_approval:'Onay bekliyor',succeeded:'Tamamlandı',failed:'Başarısız',aborted:'Durduruldu'};
type Run={status?:unknown;interrupted?:unknown;restoredHistoryOnly?:unknown;progress?:{paused?:unknown;resumable?:unknown;lifecycle?:{state?:unknown;reason?:unknown}|null}|null};
function reasonLabel(state:string,reason:unknown,resumable:boolean):string{
  if(typeof reason!=='string')return '';
  if(state==='waiting_for_user')return reason==='approval'?'onayın gerekiyor':reason==='reconcile'?'bir dış işlemin sonucunu doğrulaman gerekiyor':'';
  if(state==='paused')return reason==='interrupted'?(resumable?'sunucu kesildi, sürdürülebilir':'sunucu kesildi'):'';
  if(state==='failed'){if(reason.startsWith('budget:'))return 'ayrılan bütçe bitti';if(reason.startsWith('critic:'))return 'kalite denetimi durdurdu';}
  return '';
}
export function taskStatusLabel(run:Run):string{
  if(run.restoredHistoryOnly===true)return 'Yedekten geçmiş';
  const life=run.progress?.lifecycle,state=typeof life?.state==='string'&&Object.hasOwn(STATES,life.state)?life.state:null;
  if(state){const why=reasonLabel(state,life?.reason,run.progress?.resumable===true);return STATES[state]!+(why?' · '+why:'');}
  // Older servers answer without lifecycle.
  if(run.interrupted===true)return 'Kesintiye uğradı';
  if(run.progress?.paused===true)return 'Duraklatıldı';
  return typeof run.status==='string'&&Object.hasOwn(OLD,run.status)?OLD[run.status]!:'Bilinmiyor';
}
