import {describe,it,expect} from 'vitest';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const script=fileURLToPath(new URL('../ops/dedicated-gpu/start.sh',import.meta.url));
const shellAvailable=spawnSync('sh',['-c','exit 0']).status===0;
describe.skipIf(!shellAvailable)('dedicated Qwen launch preflight (no GPU or network)',()=>{
 it('selects the pinned 80B profile with one slot and never needs a key for metadata',()=>{
  const r=spawnSync('sh',[script,'--profile-info'],{encoding:'utf8',env:{...process.env,HAFIZE_GPU_PROFILE:'qwen80',HAFIZE_MTP_ENABLED:'false',HAFIZE_MODEL_SOURCE:'public',HAFIZE_DEDICATED_CHAT_KEY:''}});
  expect(r.status).toBe(0);
  expect(r.stdout.trim().split('|')).toEqual(['qwen80','hafize-qwen-80b','qwen3-next/Qwen3-Next-80B-A3B-Instruct-Q4_K_M.gguf','f73551b55e3796526c37772c96227151fa11af328802b8f9865d635104e280fd','76000','8192','1','public']);
 });
 it('rejects insufficient GPU memory before any download, even without a service secret',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-qwen-preflight-'));
  try{
   writeFileSync(join(dir,'nvidia-smi'),'#!/bin/sh\nprintf "24576, 24000\\n"\n',{mode:0o700});
   writeFileSync(join(dir,'curl'),'#!/bin/sh\ntouch "$HAFIZE_TEST_DOWNLOAD_MARKER"\nexit 99\n',{mode:0o700});
   const marker=join(dir,'download-called');
   const r=spawnSync('sh',[script,'--preflight'],{encoding:'utf8',env:{...process.env,PATH:dir+':'+process.env.PATH,HAFIZE_GPU_PROFILE:'qwen80',HAFIZE_MTP_ENABLED:'false',HAFIZE_MODEL_SOURCE:'public',HAFIZE_DEDICATED_CHAT_KEY:'',HAFIZE_TEST_DOWNLOAD_MARKER:marker}});
   expect(r.status).not.toBe(0);expect(r.stdout).toContain('Insufficient GPU memory');expect(existsSync(marker)).toBe(false);
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('rejects MTP for Qwen and invalid source selection before any host checks',()=>{
  for(const overrides of [{HAFIZE_MTP_ENABLED:'true'},{HAFIZE_MODEL_SOURCE:'unknown'}]){
   const r=spawnSync('sh',[script,'--profile-info'],{encoding:'utf8',env:{...process.env,HAFIZE_GPU_PROFILE:'qwen80',HAFIZE_MTP_ENABLED:'false',HAFIZE_MODEL_SOURCE:'public',...overrides}});
   expect(r.status).not.toBe(0);
  }
 });
});
