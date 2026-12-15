import {describe,it,expect} from 'vitest';
import {createSessionFailureGate,sessionFailureDelay} from './session-failure-gate.ts';
describe('session outage pressure',()=>{
 it('honors retry-after and caps excessive server values',()=>{
  expect(sessionFailureDelay(503,'ACCOUNT_SESSION_UNAVAILABLE','15',0)).toBe(60000);
  expect(sessionFailureDelay(429,null,'120',0)).toBe(120000);
  expect(sessionFailureDelay(503,null,'999999',0)).toBe(3600000);
  expect(sessionFailureDelay(503,null,'invalid',0)).toBe(15000);
  expect(sessionFailureDelay(401,'AUTH_REQUIRED',null,0)).toBe(0);
 });
 it('does not shorten an active outage or confuse elapsed time with successful login',()=>{
  let now=1000;const gate=createSessionFailureGate(()=>now);
  gate.fail(503,'ACCOUNT_SESSION_UNAVAILABLE','120');expect(gate.remaining()).toBe(120000);
  now+=1000;gate.fail(503,null,'1');expect(gate.remaining()).toBe(119000);
  now+=119000;expect(gate.remaining()).toBe(0);
  gate.fail(429,null,'15');expect(gate.remaining()).toBe(15000);
  gate.clear();expect(gate.remaining()).toBe(0);
 });
});
