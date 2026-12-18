import {describe,expect,it} from 'vitest';
import {taskStatusLabel} from './task-status.ts';

describe('taskStatusLabel',()=>{
  it('uses the lifecycle vocabulary with fixed reasons',()=>{
    expect(taskStatusLabel({status:'awaiting_approval',progress:{lifecycle:{state:'waiting_for_user',reason:'approval'}}})).toBe('Seni bekliyor · onayın gerekiyor');
    expect(taskStatusLabel({status:'aborted',progress:{lifecycle:{state:'waiting_for_user',reason:'reconcile'}}})).toBe('Seni bekliyor · bir dış işlemin sonucunu doğrulaman gerekiyor');
    expect(taskStatusLabel({status:'running',interrupted:true,progress:{resumable:true,lifecycle:{state:'paused',reason:'interrupted'}}})).toBe('Duraklatıldı · sunucu kesildi, sürdürülebilir');
    expect(taskStatusLabel({status:'running',progress:{lifecycle:{state:'retrying',reason:null}}})).toBe('Yeniden deneniyor');
    expect(taskStatusLabel({status:'aborted',progress:{lifecycle:{state:'failed',reason:'budget:tokens'}}})).toBe('Başarısız · ayrılan bütçe bitti');
    expect(taskStatusLabel({status:'aborted',progress:{lifecycle:{state:'cancelled',reason:null}}})).toBe('İptal edildi');
  });
  it('never shows a raw state or reason',()=>{
    expect(taskStatusLabel({status:'aborted',progress:{lifecycle:{state:'failed',reason:'<b>x</b>'}}})).toBe('Başarısız');
    expect(taskStatusLabel({status:'<b>',progress:{lifecycle:{state:'<b>'}}})).toBe('Bilinmiyor');
  });
  it('falls back for servers without lifecycle and keeps restored history apart',()=>{
    expect(taskStatusLabel({status:'running',interrupted:true})).toBe('Kesintiye uğradı');
    expect(taskStatusLabel({status:'aborted',progress:{paused:true}})).toBe('Duraklatıldı');
    expect(taskStatusLabel({status:'succeeded'})).toBe('Tamamlandı');
    expect(taskStatusLabel({status:'succeeded',restoredHistoryOnly:true,progress:{lifecycle:{state:'completed'}}})).toBe('Yedekten geçmiş');
  });
});
