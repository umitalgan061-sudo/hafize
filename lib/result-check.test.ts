import {describe,expect,it} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {checkRunResult,toolOutcomesFromLedger,validResultCheck} from './result-check.ts';
import {createTaskResults} from './task-results.ts';
import {migrate} from './hafize-db.ts';
import {createScheduleResultDelivery} from './schedule-result-delivery.ts';
import {checkLabel} from '../public/typed/task-notifications.ts';

const plain={encrypt:(s:string)=>'enc:'+s,decrypt:(s:string)=>s.slice(4)};
describe('background result check',()=>{
  it('reads only finished tool entries from a run ledger',()=>{
    const tools=toolOutcomesFromLedger([{action:'schedule.run',status:'completed'},{action:'tool:web_search',status:'completed'},{action:'tool:memory_save',status:'failed',detail:'MEMORY_FULL'},{action:'tool:web_fetch',status:'running'}]);
    expect(tools).toEqual([{name:'web_search',ok:true,error:null},{name:'memory_save',ok:false,error:'MEMORY_FULL'}]);
  });
  it('separates tool-backed, answer-only and unbacked-claim results',()=>{
    expect(checkRunResult('Hava 12 derece.',[{name:'web_search',ok:true}]).check).toEqual({state:'tool_backed',toolsOk:1,toolsFailed:0});
    expect(checkRunResult('Hava muhtemelen güzel.',[]).check).toEqual({state:'answer_only',toolsOk:0,toolsFailed:0});
    const claimed=checkRunResult('Notunu kaydettim.',[{name:'memory_save',ok:false,error:'MEMORY_FULL'}]);
    expect(claimed.check).toEqual({state:'unbacked_claim',toolsOk:0,toolsFailed:1});
    expect(claimed.content).toContain('Doğrulama notu:');
    expect(claimed.content.startsWith('Notunu kaydettim.')).toBe(true);
  });
  it('rejects malformed stored checks',()=>{
    expect(validResultCheck({state:'tool_backed',toolsOk:1,toolsFailed:0})).not.toBeNull();
    expect(validResultCheck({state:'verified',toolsOk:1,toolsFailed:0})).toBeNull();
    expect(validResultCheck({state:'tool_backed',toolsOk:-1,toolsFailed:0})).toBeNull();
    expect(validResultCheck({state:'tool_backed',toolsOk:1,toolsFailed:0,extra:1})).toBeNull();
    expect(validResultCheck('tool_backed')).toBeNull();
  });
  it('stores the check with the result, keeps it through backup adoption, and old results stay valid',async()=>{
    const db=new DatabaseSync(':memory:');migrate(db);
    const results=createTaskResults({db,cipherFor:()=>plain});
    let calls=0;
    const delivery=createScheduleResultDelivery({results,execute:async()=>{calls++;return {ok:true,content:'Bulundu.',check:{state:'tool_backed',toolsOk:2,toolsFailed:0}};}});
    const out=await delivery.run({ownerId:'u1',scheduleId:'s1',traceId:'t1',task:'Ara'});
    expect(out.check).toEqual({state:'tool_backed',toolsOk:2,toolsFailed:0});
    // A repeated delivery reads the stored record, check included, without running again.
    expect((await delivery.run({ownerId:'u1',scheduleId:'s1',traceId:'t1',task:'Ara'})).check).toEqual({state:'tool_backed',toolsOk:2,toolsFailed:0});
    expect(calls).toBe(1);
    const [stored]=results.list('u1');
    expect(stored!.check).toEqual({state:'tool_backed',toolsOk:2,toolsFailed:0});
    // A failed run never carries a check, and a forged one is dropped.
    results.record({ownerId:'u1',task:'x',ok:false,error:'E',check:{state:'tool_backed',toolsOk:1,toolsFailed:0}});
    results.record({ownerId:'u1',task:'y',ok:true,content:'c',check:{state:'verified'}});
    expect(results.list('u1').filter(r=>r.check)).toHaveLength(1);
    const exported=results.exportAll();
    const db2=new DatabaseSync(':memory:');migrate(db2);
    const there=createTaskResults({db:db2,cipherFor:()=>plain});
    for(const item of exported)there.adopt(item);
    expect(there.list('u1').find(r=>r.task==='Ara')!.check).toEqual({state:'tool_backed',toolsOk:2,toolsFailed:0});
  });
  it('labels results honestly and never calls them verified',()=>{
    const base={id:'r',task:'t',ok:true,content:'c',error:'',createdAt:'2026-12-16T00:00:00Z',readAt:null};
    expect(checkLabel({...base,check:{state:'tool_backed',toolsOk:2,toolsFailed:1}})).toBe('Araç sonucuyla desteklendi (2 araç başarılı, 1 araç başarısız). Yanıtın doğruluğu ayrıca denetlenmedi.');
    expect(checkLabel({...base,check:{state:'answer_only',toolsOk:0,toolsFailed:0}})).toContain('araç kullanılmadı');
    expect(checkLabel({...base,check:{state:'unbacked_claim',toolsOk:0,toolsFailed:1}})).toContain('desteklenmeyen');
    expect(checkLabel(base)).toBe('');
    expect(checkLabel({...base,ok:false,check:{state:'tool_backed',toolsOk:1,toolsFailed:0}})).toBe('');
    for(const state of ['tool_backed','answer_only','unbacked_claim'])expect(checkLabel({...base,check:{state,toolsOk:1,toolsFailed:0}})).not.toMatch(/doğrulandı/i);
  });
});

describe('task evidence consistency across ledger, backup and notifications',()=>{
  it('distinguishes an answer after failed calls from a tool-free answer',()=>{
    const failed=checkRunResult('Bilgiye ulaşamadım.',[{name:'web_search',ok:false,error:'TIMEOUT'},{name:'research_run',ok:false,error:'QUOTA'}]);
    expect(failed.check).toEqual({state:'answer_only',toolsOk:0,toolsFailed:2});
    const result={id:'r',task:'t',ok:true,content:failed.content,error:'',createdAt:'2026-12-16T00:00:00Z',readAt:null,check:failed.check};
    expect(checkLabel(result)).toContain('2 araç denemesi başarısız');
    expect(checkLabel(result)).not.toContain('araç kullanılmadı');
  });
  it('rejects contradictory receipts and nonnumeric counts',()=>{
    const base={id:'r',task:'t',ok:true,content:'c',error:'',createdAt:'2026-12-16T00:00:00Z',readAt:null};
    for(const check of [{state:'tool_backed',toolsOk:0,toolsFailed:1},{state:'answer_only',toolsOk:1,toolsFailed:0},{state:'tool_backed',toolsOk:'1',toolsFailed:0},{state:'tool_backed',toolsOk:10001,toolsFailed:0}]){
      expect(validResultCheck(check)).toBeNull();
      expect(checkLabel({...base,check})).toBe('');
    }
    expect(validResultCheck({state:'answer_only',toolsOk:0,toolsFailed:2})).not.toBeNull();
  });
  it('does not turn malformed ledger action names into successful evidence',()=>{
    expect(toolOutcomesFromLedger([
      {action:'tool:',status:'completed'},
      {action:'tool:bad name',status:'completed'},
      {action:'tool:'+ 'x'.repeat(129),status:'completed'},
      {action:'tool:research_run',status:'completed'}
    ])).toEqual([{name:'research_run',ok:true,error:null}]);
  });
  it('retains result text but drops impossible proof on recording and backup adoption',()=>{
    const db=new DatabaseSync(':memory:');migrate(db);
    const destDb=new DatabaseSync(':memory:');migrate(destDb);
    try {
      const results=createTaskResults({db,cipherFor:()=>plain});
      results.record({ownerId:'u1',task:'x',ok:true,content:'Sonuç',check:{state:'tool_backed',toolsOk:0,toolsFailed:2}});
      expect(results.list('u1')[0]).toMatchObject({content:'Sonuç',ok:true});
      expect(results.list('u1')[0]!.check).toBeUndefined();
      const copy=results.exportAll();
      const dest=createTaskResults({db:destDb,cipherFor:()=>plain});
      for(const row of copy)dest.adopt({...row,check:{state:'answer_only',toolsOk:1,toolsFailed:0}});
      expect(dest.list('u1')[0]!.content).toBe('Sonuç');
      expect(dest.list('u1')[0]!.check).toBeUndefined();
    } finally {db.close();destDb.close();}
  });
});
