import {it,expect} from 'vitest';
import {existsSync,mkdtempSync,writeFileSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'vite';
const chrome=['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!chrome)('loads a verified GLB, renders skin animation and a complete 3D turn',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'hafize-3d-browser-'));
 let browser:ReturnType<typeof spawn>|undefined,ws:WebSocket|undefined;
 try{
  const entry=fileURLToPath(new URL('../scripts/fixtures/animal-3d-browser.mjs',import.meta.url));
  await build({configFile:false,publicDir:false,logLevel:'silent',build:{outDir:dir,emptyOutDir:false,minify:false,lib:{entry,name:'Animal3DTest',formats:['iife'],fileName:()=> 'test.js'}}});
  const bundle=join(dir,'test.js');expect(existsSync(bundle),readdirSync(dir).join(',')).toBe(true);
  const html=join(dir,'test.html');writeFileSync(html,'<!doctype html><html><body>ANIMAL_3D_BROWSER_PENDING<script src="test.js"></script></body></html>');
  const profile=join(dir,'profile'),portFile=join(profile,'DevToolsActivePort');
  browser=spawn(chrome!,['--headless','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,pathToFileURL(html).href],{stdio:'ignore'});
  for(let i=0;i<100&&!existsSync(portFile);i++)await delay(100);
  const port=Number(readFileSync(portFile,'utf8').split('\n')[0]);expect(port).toBeGreaterThan(0);
  const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json() as {type:string;webSocketDebuggerUrl:string}[];
  const page=pages.find(p=>p.type==='page');expect(page).toBeDefined();
  ws=new WebSocket(page!.webSocketDebuggerUrl);
  await new Promise<void>((resolve,reject)=>{ws!.addEventListener('open',()=>resolve(),{once:true});ws!.addEventListener('error',()=>reject(Error('CDP connection failed')),{once:true});});
  let sequence=0;
  const evaluate=(expression:string)=>new Promise<string>((resolve,reject)=>{
   const id=++sequence;
   const timeout=setTimeout(()=>{ws!.removeEventListener('message',onMessage);reject(Error('CDP evaluation timed out'));},5000);
   const onMessage=(e:MessageEvent)=>{const m=JSON.parse(String(e.data));if(m.id!==id)return;clearTimeout(timeout);ws!.removeEventListener('message',onMessage);if(m.error||m.result?.exceptionDetails)reject(Error(JSON.stringify(m)));else resolve(String(m.result?.result?.value??''));};
   ws!.addEventListener('message',onMessage);ws!.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));
  });
  let result='';
  for(let i=0;i<150;i++){
   result=await evaluate('document.body?.textContent || ""');
   if(result.includes('ANIMAL_3D_BROWSER_OK')||result.includes('ANIMAL_3D_BROWSER_FAILED'))break;
   await delay(200);
  }
  console.log(result.slice(0,3000));expect(result).toBe('ANIMAL_3D_BROWSER_OK');
 }finally{ws?.close();if(browser){browser.kill();for(let i=0;i<20&&browser.exitCode===null&&browser.signalCode===null;i++)await delay(50);}rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},90000);
