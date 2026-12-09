import {describe,it,expect} from 'vitest';
import {installationAtLogin,installationIdFromCookie,deviceRef,recordDevice,changeDevice,deviceSummary} from './account-device-summary.ts';
describe('per-device administration',()=>{
 it('scopes references to the account and keeps tags and opt-in separate',()=>{
  const now=Date.now(),first=installationAtLogin(undefined,'101','test'),second=installationAtLogin(undefined,'101','test');
  const ref=deviceRef(first.id),other=deviceRef(second.id);
  expect(installationIdFromCookie(first.cookie,'101','test')).toBe(first.id);
  expect(deviceRef(installationIdFromCookie(first.cookie,'102','test'))).not.toBe(ref);
  let records=recordDevice({},first.id,'Telefon · iOS',now);
  records=recordDevice(records,second.id,'Bilgisayar · Windows',now);
  expect(changeDevice(records,ref,'request',{},now).code).toBe('REQUESTS_DISABLED');
  records=changeDevice(records,ref,'tag',{tag:'Telefon 1'},now).records;
  records=changeDevice(records,ref,'enable',{},now).records;
  records=changeDevice(records,ref,'request',{},now).records;
  expect(changeDevice(records,other,'request',{},now).code).toBe('REQUESTS_DISABLED');
  expect(deviceSummary(records,now).recent.find(r=>r.ref===other)?.tag).toBe('');
  expect(deviceSummary(records,now).recent.find(r=>r.ref===ref)?.locationRequest.state).toBe('pending');
  expect(changeDevice(records,ref,'decline',{at:now},now+1).request?.state).toBe('declined');
  expect(changeDevice(records,'f'.repeat(64),'tag',{tag:'other'},now).code).toBe('NOT_FOUND');
  records=recordDevice(records,first.id,'Telefon · iOS',now+1);
  expect(deviceSummary(records,now+1).recent.find(r=>r.ref===ref)?.tag).toBe('Telefon 1');
  expect(JSON.stringify(deviceSummary(records,now+1))).not.toContain(first.id);
 });
 it('stores only an explicit one-time device share and redacts expired coordinates',()=>{
  const now=Date.now(),id='a'.repeat(64),other='b'.repeat(64),ref=deviceRef(id);
  let records=recordDevice({},id,'Telefon · Android',now);
  records=recordDevice(records,other,'Bilgisayar · Windows',now);
  expect(changeDevice(records,ref,'share',{lat:91,lng:0,accuracy:5},now).code).toBe('INVALID_LOCATION');
  records=changeDevice(records,ref,'share',{lat:39.9,lng:32.8,accuracy:20},now).records;
  expect(deviceSummary(records,now).recent.find(r=>r.ref===ref)).toMatchObject({lat:39.9,lng:32.8,loc_src:'precise'});
  expect(deviceSummary(records,now).recent.find(r=>r.ref===deviceRef(other))?.lat).toBeNull();
  expect(deviceSummary(records,now+900001).recent.find(r=>r.ref===ref)?.lat).toBeNull();
  records=changeDevice(records,ref,'clear',{},now+1).records;
  expect(deviceSummary(records,now+1).recent.find(r=>r.ref===ref)?.lat).toBeNull();
 });
});


it('completes an explicitly accepted request atomically and rejects stale requests',()=>{
 const now=Date.now(),id='a'.repeat(64),other='b'.repeat(64),ref=deviceRef(id);
 let rows=recordDevice({},id,'Telefon · iOS',now);
 rows=recordDevice(rows,other,'Bilgisayar · Windows',now);
 rows=changeDevice(rows,ref,'enable',{},now).records;
 rows=changeDevice(rows,ref,'request',{},now).records;
 const fix={lat:39.9,lng:32.8,accuracy:20,at:now};
 expect(changeDevice(rows,deviceRef(other),'share',fix,now+1).code).toBe('REQUEST_NOT_PENDING');
 expect(changeDevice(rows,ref,'share',{...fix,at:now-1},now+1).code).toBe('REQUEST_NOT_PENDING');
 const declined=changeDevice(rows,ref,'decline',{at:now},now+1).records;
 expect(changeDevice(declined,ref,'share',fix,now+2).code).toBe('REQUEST_NOT_PENDING');
 const done=changeDevice(rows,ref,'share',fix,now+1);
 expect(done.code).toBe('OK');expect(done.request?.state).toBe('shared');
 expect(deviceSummary(done.records,now+1).recent.find(r=>r.ref===ref)).toMatchObject({lat:39.9,loc_acc:20});
 expect(deviceSummary(done.records,now+1).recent.find(r=>r.ref===deviceRef(other))?.lat).toBeNull();
 expect(changeDevice(done.records,ref,'share',fix,now+2).code).toBe('REQUEST_NOT_PENDING');
});
