import {it,expect} from 'vitest';
import {existsSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build} from 'vite';
const chrome=['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!chrome)('loads a verified GLB, renders skin animation and a complete 3D turn',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'hafize-3d-browser-'));
 try{
  const entry=fileURLToPath(new URL('./fixtures/animal-3d-browser.mjs',import.meta.url));
  await build({configFile:false,publicDir:false,logLevel:'silent',build:{outDir:dir,emptyOutDir:false,minify:false,lib:{entry,name:'Animal3DTest',formats:['iife'],fileName:()=> 'test.js'}}});
  const html=join(dir,'test.html');writeFileSync(html,'<!doctype html><html><body>ANIMAL_3D_BROWSER_PENDING<script src="test.js"></script></body></html>');
  const output=execFileSync(chrome!,['--headless','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--virtual-time-budget=20000','--dump-dom',pathToFileURL(html).href],{encoding:'utf8',timeout:45000,stdio:['ignore','pipe','ignore'],maxBuffer:4*1024*1024});
  const result=output.match(/<body>\s*(ANIMAL_3D_BROWSER_[\s\S]*?)<\/body>/)?.[1]??output;
  console.log(result.slice(0,3000));expect(result).toContain('ANIMAL_3D_BROWSER_OK');
 }finally{rmSync(dir,{recursive:true,force:true});}
},90000);
