import {execFileSync} from 'node:child_process';
import {expect,it} from 'vitest';

it('exercises real HTTP production authorization for member administration',()=>{
  const output=execFileSync(process.execPath,['scripts/test-member-access.mjs'],{encoding:'utf8',timeout:30000});
  expect(output).toContain('Google owner, member and anonymous authorization verified');
},35000);
