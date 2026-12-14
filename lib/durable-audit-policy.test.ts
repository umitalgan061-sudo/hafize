import {describe,expect,it} from 'vitest';
import {createDurableAuditPolicy} from './durable-audit-policy.ts';
describe('durable audit policy',()=>{
  it('keeps every write and failure but samples successful polling once per interval',()=>{
    const p=createDurableAuditPolicy({intervalMs:1000});
    expect(p.shouldWrite('a','GET',200,0)).toBe(true);
    expect(p.shouldWrite('a','GET',200,10)).toBe(false);
    expect(p.shouldWrite('a','HEAD',304,20)).toBe(false);
    expect(p.shouldWrite('a','POST',200,30)).toBe(true);
    expect(p.shouldWrite('a','GET',500,40)).toBe(true);
    expect(p.shouldWrite('a','GET',403,50)).toBe(true);
    expect(p.shouldWrite('a','GET',429,60)).toBe(true);
    expect(p.shouldWrite('b','GET',200,70)).toBe(true);
    expect(p.shouldWrite('a','GET',200,1001)).toBe(true);
    expect(p.status()).toMatchObject({skipped:2});
  });
  it('reduces an hour of 30-second polling from 120 durable writes to 4',()=>{
    const p=createDurableAuditPolicy();let writes=0;
    for(let t=0;t<3600000;t+=30000)if(p.shouldWrite('owner','GET',200,t))writes++;
    expect(writes).toBe(4);
  });
  it('bounds memory and tolerates a clock that moves backwards',()=>{
    const p=createDurableAuditPolicy({maxEntries:2});
    p.shouldWrite('a','GET',200,100);p.shouldWrite('b','GET',200,100);p.shouldWrite('c','GET',200,100);
    expect(p.status().tracked).toBe(2);
    expect(p.shouldWrite('b','GET',200,50)).toBe(true);
  });
});
