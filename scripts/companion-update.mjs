#!/usr/bin/env node
// Updates the Hafize Windows helper from GitHub, safely:
//   node scripts/companion-update.mjs          check and update
//   node scripts/companion-update.mjs --check  only report
// The new code is taken only when GitHub's main and the live Hafize report the same helper hash (two
// independent sources); after the update the files are hashed again and the update is undone on a mismatch.
// This is an integrity check against the published release, not a cryptographic signature.
import {execFileSync} from 'node:child_process';
import net from 'node:net';
import {fileURLToPath} from 'node:url';
import {COMPANION_FILES,fingerprintOf,sourceFingerprint} from '../browser-worker/fingerprint.mjs';
import {expectedVersions} from '../browser-worker/version-check.mjs';
import {planCompanionUpdate} from './companion-update-plan.mjs';

const args=process.argv.slice(2);
if(args.some(a=>a!=='--check'))throw Error('Bilinmeyen secenek. Kullanim: node scripts/companion-update.mjs [--check]');
const root=fileURLToPath(new URL('..',import.meta.url));
const git=(...a)=>execFileSync('git',a,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const portInUse=()=>new Promise(resolve=>{const s=net.connect({host:'127.0.0.1',port:18787});s.setTimeout(1500);s.once('connect',()=>{s.destroy();resolve(true);});s.once('timeout',()=>{s.destroy();resolve(false);});s.once('error',()=>resolve(false));});

const watched=[...COMPANION_FILES,'scripts/companion-update.mjs','scripts/companion-update-plan.mjs'];
const local=sourceFingerprint(root,COMPANION_FILES);
console.log('Kurulu yardimci: '+(local??'okunamadi'));
const expected=(await expectedVersions())?.companion??null;
console.log('Canli Hafize bekliyor: '+(expected??'okunamadi'));
const branch=git('rev-parse','--abbrev-ref','HEAD');
const dirty=git('status','--porcelain','--',...watched)!=='';
const running=await portInUse();
git('fetch','--quiet','origin','main');
// Blobs byte for byte, as GitHub's main holds them.
const remote=fingerprintOf(file=>{try{return execFileSync('git',['cat-file','-p','origin/main:'+file],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']});}catch{return null;}},COMPANION_FILES);
const plan=planCompanionUpdate({branch,dirty,running,local,remote,expected});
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
