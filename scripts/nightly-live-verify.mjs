import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {latencyLine,measureLiveLatency,runLiveFunctionCheck} from './live-function-check.mjs';
const expected=process.env.EXPECTED_SHA;
if(!/^[a-f0-9]{40}$/.test(expected||'')||execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()!==expected)throw Error('EXPECTED_CHECKOUT_SHA_MISMATCH');
const origin='https://hafize-free.onrender.com';
const read=async path=>{const response=await fetch(origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(90000)});if(!response.ok)throw Error('LIVE_HTTP_'+response.status);return response.json();};
const release=await read('/release.json?t='+Date.now()),health=await read('/api/health/live');
if(release?.commit!==expected||health?.status!=='ok'||health?.revision!==expected)throw Error('LIVE_REVISION_OR_HEALTH_MISMATCH');
const line='Yayın sonrası ikinci doğrulama başarılı: '+expected+' (canlı marker ve sağlık).';
console.log(line);if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,line+'\n');
const functions=await runLiveFunctionCheck(origin);
for(const item of [...functions.passed.map(t=>'İşlev doğrulandı: '+t),...functions.warnings.map(t=>'Uyarı: '+t)]){console.log(item);if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,item+'\n');}
try{const speed=latencyLine(await measureLiveLatency(origin));console.log(speed);if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,speed+'\n');}catch{}
if(!functions.ok)throw Error('LIVE_FUNCTION_CHECK_FAILED: '+functions.failures.join('; '));
