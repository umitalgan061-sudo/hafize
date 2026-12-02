import {describe,it,expect,vi} from 'vitest';
import {summarizeCiFailure,readCiFailureLog,trustedCiLogLocation} from './github-ci-diagnostics.ts';
describe('CI failure diagnostics',()=>{
 it('extracts the actual browser timeout and location without arbitrary log text',()=>{
  const log='2026-12-01T16:36:11Z page.waitForFunction: Timeout 30000ms exceeded.\n2026-12-01T16:36:11Z at /home/runner/work/kale-muhafizi-ar/kale-muhafizi-ar/scripts/browser-smoke.mjs:27:14 {\nsecret=arbitrary-private-value\nProcess completed with exit code 1.';
  expect(summarizeCiFailure(log)).toEqual([{code:'TIMEOUT',timeoutMs:30000,path:'scripts/browser-smoke.mjs',line:27,column:14},{code:'NONZERO_EXIT',exitCode:1}]);
 });
 it('downloads exactly one trusted redirect without credentials',async()=>{
  const download=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>{
   expect(init?.headers).toBeUndefined();expect(init?.redirect).toBe('error');
   return new Response('SyntaxError\n at /home/runner/work/demo/demo/src/main.js:3:2');
  });
  const signal=new AbortController().signal;
  expect(await readCiFailureLog(new Response(null,{status:302,headers:{location:'https://example.blob.core.windows.net/logs/job?sig=private'}}),download,signal)).toEqual({findings:[{code:'SYNTAX_ERROR',path:'src/main.js',line:3,column:2}],truncated:false});
  for(const location of ['https://example.com/log','http://example.blob.core.windows.net/log','https://example.blob.core.windows.net.evil.test/log','https://user:pass@example.blob.core.windows.net/log','https://127.0.0.1/log']){
   expect(trustedCiLogLocation(location)).toBeNull();
   await expect(readCiFailureLog(new Response(null,{status:302,headers:{location}}),download,signal)).rejects.toMatchObject({code:'GITHUB_LOG_REDIRECT_BLOCKED'});
  }
  expect(download).toHaveBeenCalledTimes(1);
 });
 it('bounds large log responses and excludes traversal paths',async()=>{
  const signal=new AbortController().signal;
  expect(await readCiFailureLog(new Response('x'.repeat(2*1024*1024+1)),vi.fn(),signal)).toEqual({findings:[],truncated:true});
  expect(summarizeCiFailure('TypeError\nat /home/runner/work/demo/demo/../secret.js:1:2')).toEqual([{code:'TYPE_ERROR'}]);
 });
});
