#!/usr/bin/env node
// Updates the Hafize Windows helper from GitHub, safely:
//   node scripts/companion-update.mjs          check and update
//   node scripts/companion-update.mjs --check  only report
// The new code is taken only when GitHub's main and the live Hafize report the same helper hash (two
// independent sources); after the update the files are hashed again and the update is undone on a mismatch.
// This is an integrity check against the published release, not a cryptographic signature.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {COMPANION_FILES,fingerprintOf,sourceFingerprint} from '../browser-worker/fingerprint.mjs';
import {readLiveVersions} from '../browser-worker/version-check.mjs';
import {identifyPortHolder} from './companion-port.mjs';
import {planCompanionUpdate} from './companion-update-plan.mjs';

const args=process.argv.slice(2);
if(args.some(a=>a!=='--check'))throw Error('Bilinmeyen secenek. Kullanim: node scripts/companion-update.mjs [--check]');
const root=fileURLToPath(new URL('..',import.meta.url));
const git=(...a)=>execFileSync('git',a,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();

const watched=[...COMPANION_FILES,'browser-worker/version-check.mjs','scripts/companion-update.mjs','scripts/companion-update-plan.mjs','scripts/companion-port.mjs'];
const local=sourceFingerprint(root,COMPANION_FILES);
console.log('Kurulu yardimci: '+(local??'okunamadi'));
const live=await readLiveVersions();
const expected=live.versions?.companion??null;
console.log('Canli Hafize bekliyor: '+(expected??'okunamadi'+(live.failure?' ('+live.failure.kind+(live.failure.code?' '+live.failure.code:live.failure.status?' '+live.failure.status:'')+')':'')));
const branch=git('rev-parse','--abbrev-ref','HEAD');
const dirty=git('status','--porcelain','--',...watched)!=='';
const portHolder=await identifyPortHolder();
const running=portHolder!=='free';
if(expected){
 try{git('fetch','--quiet','origin','main');}
 catch{console.log('GitHub\'dan main okunamadi (git fetch basarisiz); guncelleme yapilmadi. Internet veya git kimlik ayarini kontrol edin.');process.exit(1);}
}
// Blobs byte for byte, as GitHub's main holds them.
const remote=fingerprintOf(file=>{try{return execFileSync('git',['cat-file','-p','origin/main:'+file],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']});}catch{return null;}},COMPANION_FILES);
const plan=planCompanionUpdate({branch,dirty,running,local,remote,expected,liveFailure:live.failure,portHolder,messageOptions:{command:'node scripts/companion-update.mjs'+(args.includes('--check')?' --check':'')}});
if(expected&&remote)console.log('GitHub main: '+remote);
if(plan.action==='update'&&args.includes('--check'))console.log('Yeni yardimci surumu hazir; uygulamak icin komutu --check olmadan calistirin.');
else console.log(plan.message);
if(plan.action!=='update'||args.includes('--check')){process.exitCode=plan.action==='stop'?1:0;}
else{
 const before=git('rev-parse','HEAD');
 try{git('merge','--ff-only','--quiet','origin/main');}
 catch{console.log('Ileri sarma yapilamadi (yerel commit olabilir); guncelleme yapilmadi.');process.exit(1);}
 const after=sourceFingerprint(root,COMPANION_FILES);
 if(after!==expected){
  git('reset','--keep',before);
  console.log('Guncellenen dosyalar beklenen surumle eslesmedi; onceki surume geri donuldu ('+before.slice(0,7)+').');
  process.exit(1);
 }
 console.log('Yardimci guncellendi: '+after+'. Simdi yeniden baslatin:');
 console.log('  node browser-worker/local-companion.mjs');
}
