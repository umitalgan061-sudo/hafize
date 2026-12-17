import {describe,expect,it} from 'vitest';
import {retryableStart} from './headless-browser.ts';

// A cold Chromium on the owner's computer gets one fresh start after a
// startup timeout. The cloud worker never retries: a second Chromium could
// push the 512 MB service over its limit.
describe('browser start retry',()=>{
 it('retries only startup timeouts on the owner computer',()=>{
  expect(retryableStart(Object.assign(Error('BROWSER_START_TIMEOUT'),{code:'BROWSER_START_TIMEOUT'}),true)).toBe(true);
  expect(retryableStart(Error('BROWSER_CONNECT_TIMEOUT'),true)).toBe(true);
 });
 it('never retries on the server or for other failures',()=>{
  expect(retryableStart(Error('BROWSER_START_TIMEOUT'),false)).toBe(false);
  for(const code of ['BROWSER_NOT_FOUND','BROWSER_EXITED','BROWSER_MEMORY_PRESSURE','BROWSER_CONNECT_FAILED','BROWSER_START_FAILED'])
   expect(retryableStart(Object.assign(Error(code),{code}),true),code).toBe(false);
  expect(retryableStart(null,true)).toBe(false);
 });
});
