import {execFileSync} from 'node:child_process';
import {expect,it} from 'vitest';
it('restores only a verified Google owner after local storage replacement and invalidates on logout',()=>{
 const output=execFileSync(process.execPath,['scripts/test-owner-session-recovery.mjs'],{encoding:'utf8',timeout:30000});
 expect(output).toContain('OK: verified owner survives instance replacement');
},35000);
