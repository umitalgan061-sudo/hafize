import {randomBytes} from 'node:crypto';
import {freemem} from 'node:os';
import {createHeadlessBrowser} from '../lib/headless-browser.ts';
import {createEgressProxy} from './egress.mjs';
import {createSessionManager} from './session.mjs';
import {verifyLocalBrowser} from './local-smoke.mjs';
import {createLocalBrowserServer,LOCAL_BROWSER_PORT} from './local-server.mjs';

if(Number(process.versions.node.split('.')[0])<24)throw Error('Node.js 24 veya daha yeni surum gerekli.');
const proxy=createEgressProxy();
const address=await proxy.start();
const browser=createHeadlessBrowser({idleMs:15000,isolatedProxy:address,localSandbox:true});
if(!browser.available){proxy.close();throw Error('Chrome, Edge veya Chromium bulunamadi.');}
console.log('Yerel Chromium sandbox, ekran ve tiklama testi yapiliyor...');
const startupTimeout=setTimeout(()=>{browser.shutdown();proxy.close();console.error('Yerel Chromium testi zaman asimina ugradi.');process.exit(1);},70000);
try{await verifyLocalBrowser(browser);console.log('Yerel Chromium testi basarili.');}
catch(error){proxy.close();const candidate=String(error?.code||error?.message||'');const code=/^(?:BROWSER|LOCAL|CDP)_[A-Z_]+$/.test(candidate)?candidate:'LOCAL_CHROMIUM_SELF_TEST_FAILED';console.error('Yerel Chromium testi basarisiz: '+code+'. Chrome/Edge ve kurumsal tarayici politikalari kontrol edilmeli.');process.exitCode=1;throw Error(code);}
finally{clearTimeout(startupTimeout);}
if(process.argv.includes('--self-test')){proxy.close();process.exit(0);}
const pairingCode=randomBytes(32).toString('hex');
const memoryCheck=()=>({pressure:freemem()<768*1024*1024});
const manager=createSessionManager({browser,memoryCheck,report:event=>console.log(JSON.stringify({component:'local-browser',...event})),onStall:()=>{browser.shutdown();setTimeout(()=>process.exit(1),1000);}});
const local=createLocalBrowserServer({manager,pairingCode,available:()=>browser.available,port:LOCAL_BROWSER_PORT});
try{await local.start();}catch(error){browser.shutdown();proxy.close();throw error;}
console.log('Hafize Yerel Tarayici hazir. Sadece 127.0.0.1:'+LOCAL_BROWSER_PORT+' dinleniyor.');
console.log('Hafize tarayici panelinde Yerel motoru bagla dugmesine basin.');
console.log('Eslesme kodu (sadece bu oturum icin; kimseyle paylasmayin):');
console.log(pairingCode);
console.log('Kapatmak icin Ctrl+C. Mevcut Chrome profiliniz kullanilmaz.');
const timer=setInterval(()=>void manager.reap(),15000);timer.unref();
const memoryTimer=setInterval(()=>{if(memoryCheck().pressure&&manager.snapshot().state!=='idle')manager.interruptMemory();},2000);memoryTimer.unref();
let stopping=false;
async function shutdown(){if(stopping)return;stopping=true;clearInterval(timer);clearInterval(memoryTimer);const deadline=setTimeout(()=>process.exit(0),5000);deadline.unref();try{await manager.dispose();}finally{browser.shutdown();proxy.close();await local.close().catch(()=>{});clearTimeout(deadline);}}
process.once('SIGINT',()=>void shutdown());process.once('SIGTERM',()=>void shutdown());
