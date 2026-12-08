import {describe,it,expect} from 'vitest';
import {installationAtLogin,recordDevice,deviceSummary,DEVICE_RETENTION_MS,DEVICE_LIMIT} from './account-device-summary.ts';
describe('account device summaries',()=>{
 it('deduplicates repeated sign-ins and scopes a browser to its own account',()=>{
  const secret='test-secret',first=installationAtLogin(undefined,'101',secret);
  const cookie=first.cookie.split(';')[0];
  expect(installationAtLogin(cookie,'101',secret).id).toBe(first.id);
  expect(installationAtLogin(cookie,'102',secret).id).not.toBe(first.id);
  const next=installationAtLogin(undefined,'101',secret);
  const now=Date.now();
  let records=recordDevice({},first.id,'Telefon · Android · Chrome',now);
  records=recordDevice(records,first.id,'Telefon · Android · Chrome',now+1);
  records=recordDevice(records,next.id,'Bilgisayar · Windows · Edge',now+2);
  const result=deviceSummary(records,now+2);
  expect(result).toMatchObject({total:2,phone:1,computer:1,tablet:0,unknown:0});
  expect(JSON.stringify(result)).not.toContain(first.id);
  expect(deviceSummary(records,now+DEVICE_RETENTION_MS+3).total).toBe(0);
 });
 it('limits history and does not invent records from old device labels',()=>{
  const now=Date.now();let data={};
  for(let i=0;i<40;i++)data=recordDevice(data,i.toString(16).padStart(64,'0'),'Tablet · iOS',now+i);
  expect(deviceSummary(data,now+40).total).toBe(DEVICE_LIMIT);
  expect(deviceSummary(undefined,now).total).toBe(0);
 });
});
