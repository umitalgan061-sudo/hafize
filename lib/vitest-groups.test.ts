import {readdirSync,readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {REAL_CHROMIUM_TESTS} from '../vitest.config.ts';

// Every test file that starts a real Chromium runs in its own sequential group after the parallel
// suite; one left among the parallel files would compete for the CPU again.
it('keeps every real-Chromium test file in the sequential group',()=>{
  const dir=new URL('.',import.meta.url);
  const starting=readdirSync(dir).filter(f=>f.endsWith('.test.ts')&&/skipIf\(!findBrowser\(\)\)/.test(readFileSync(new URL(f,dir),'utf8'))).map(f=>'lib/'+f).sort();
  expect(starting.length).toBeGreaterThan(0);
  expect([...REAL_CHROMIUM_TESTS].sort()).toEqual(starting);
});
