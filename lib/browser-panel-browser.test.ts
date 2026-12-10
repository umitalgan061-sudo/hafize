import {it,expect} from 'vitest';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'vite';
import {createHeadlessBrowser,findBrowser} from './headless-browser.ts';

it.skipIf(!findBrowser()).each([{width:1280,height:900},{width:1667,height:895},{width:390,height:640}])('fits browser panel to $width x $height and exercises navigation and cleanup',async(size)=>{
 const dir=mkdtempSync(join(tmpdir(),'hafize-browser-panel-'));
 const browser=createHeadlessBrowser({idleMs:1000});
 let page:Awaited<ReturnType<typeof browser.openPage>>|undefined;
 try{
  await build({configFile:false,publicDir:false,logLevel:'silent',build:{outDir:dir,emptyOutDir:false,minify:false,lib:{entry:fileURLToPath(new URL('../scripts/fixtures/browser-panel-smoke.ts',import.meta.url)),name:'HafizeBrowserPanelSmoke',formats:['iife'],fileName:()=> 'test.js'}}});
  page=await browser.openPage({guardNetwork:true,...size});
  const html=readFileSync(fileURLToPath(new URL('../public/index.html',import.meta.url)),'utf8');
  const css=[...html.matchAll(/<link\s+rel="stylesheet"\s+href="\/([^"?]+)(?:\?[^" ]*)?"[^>]*>/g)].filter(m=>!m[0].includes('media="print"')).map(m=>readFileSync(fileURLToPath(new URL('../public/'+m[1],import.meta.url)),'utf8')).join('\n');
  await page.evaluate(`(()=>{const s=document.createElement('style');s.textContent=${JSON.stringify(css)};document.head.append(s);})()`);
  await page.evaluate(readFileSync(join(dir,'test.js'),'utf8'));
  let result='PENDING';
  for(let i=0;i<40&&result==='PENDING';i++){await delay(50);result=await page.evaluate<string>('globalThis.__browserPanelSmoke');}
  expect(result).toBe('BROWSER_PANEL_OK');
 }finally{await page?.close();browser.shutdown();rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},60000);
