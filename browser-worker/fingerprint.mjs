import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
// Which code a browser engine runs, independent of commits: the cloud worker and the Windows helper are
// deployed apart from the main app, so "same commit" said nothing when only the app had changed. Both
// sides hash the same file list; a match means the engine already runs the current code.
export const WORKER_FILES=Object.freeze(['browser-worker/server.mjs','browser-worker/egress.mjs','browser-worker/session.mjs','browser-worker/memory.mjs','browser-worker/policy.mjs','browser-worker/shared-tab.mjs','browser-worker/fingerprint.mjs','lib/headless-browser.ts','lib/memory-headroom.ts','lib/web-tools.ts','lib/plaintext-credential-policy.ts']);
export const COMPANION_FILES=Object.freeze(['browser-worker/local-companion.mjs','browser-worker/local-server.mjs','browser-worker/local-smoke.mjs','browser-worker/egress.mjs','browser-worker/session.mjs','browser-worker/memory.mjs','browser-worker/policy.mjs','browser-worker/shared-tab.mjs','browser-worker/fingerprint.mjs','lib/headless-browser.ts','lib/memory-headroom.ts','lib/web-tools.ts','lib/plaintext-credential-policy.ts']);
export const FINGERPRINT=/^sha256:[a-f0-9]{16}$/;
/** sha256 over the files' paths and contents, line endings made LF (a Windows checkout may hold CRLF). */
export function fingerprintOf(read,files){
 const hash=createHash('sha256');
 for(const file of [...files].sort()){const text=read(file);if(typeof text!=='string')return null;hash.update(file).update('\0').update(text.replace(/\r\n/g,'\n')).update('\0');}
 return 'sha256:'+hash.digest('hex').slice(0,16);
}
export function sourceFingerprint(root,files){
 return fingerprintOf(file=>{try{return readFileSync(join(root,file),'utf8');}catch{return null;}},files);
}
