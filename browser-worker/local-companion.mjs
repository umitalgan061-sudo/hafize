import {randomBytes} from 'node:crypto';
import {freemem} from 'node:os';
import {lookup} from 'node:dns/promises';
import {privateMapPin,approvedMapAddress,TARGET} from './policy.mjs';
import {createHeadlessBrowser} from '../lib/headless-browser.ts';
import {createEgressProxy} from './egress.mjs';
import {createSessionManager} from './session.mjs';
import {verifyLocalBrowser} from './local-smoke.mjs';
import {createLocalBrowserServer,LOCAL_BROWSER_PORT} from './local-server.mjs';
import {fileURLToPath} from 'node:url';
import {COMPANION_FILES,sourceFingerprint} from './fingerprint.mjs';
import {checkCompanionVersion} from './version-check.mjs';

if(Number(process.versions.node.split('.')[0])<24)throw Error('Node.js 24 veya daha yeni surum gerekli.');
const pinArg=process.argv.slice(2).filter(x=>x.startsWith('--approved-map-ip='));
if(pinArg.length>1||process.argv.slice(2).some(x=>x!=='--self-test'&&x!=='--quiet'&&x!=='--handoff-test'&&x!=='--no-general-web'&&x!=='--no-version-check'&&!x.startsWith('--approved-map-ip=')))throw Error('LOCAL_BROWSER_ARGUMENT_INVALID');
const pin=pinArg[0]?.slice('--approved-map-ip='.length)||'';
if(pinArg.length&&!privateMapPin(pin))throw Error('LOCAL_MAP_PIN_INVALID');
const quiet=process.argv.includes('--quiet');
// Public https sites for the shared tab. Every connection is still pinned to a
// resolved public IPv4 address; intranet, loopback and metadata stay closed.
const generalWeb=!process.argv.includes('--no-general-web');
// Which code this helper runs; Hafize compares it with what the live app expects.
const SOURCE=sourceFingerprint(fileURLToPath(new URL('..',import.meta.url)),COMPANION_FILES);
const report=event=>{if(!quiet)console.log(JSON.stringify({component:'local-browser',...event}));};
if(pin){
 let matches=false;
 try{matches=approvedMapAddress(TARGET,await lookup(TARGET,{all:true,family:4}),pin)===pin;}catch{}
 console.log(matches?'Onayli kurumsal harita hedefi etkin: sadece Kent Rehberi HTTPS/443.':'Kurumsal DNS henuz onayli IP ile eslesmiyor. Kent Rehberi engelli; motor beklemede.');
 // Proxy rechecks the approved address before every connection. Startup
 // need not fail on disconnected corporate Wi-Fi or before DNS is ready.
}else if(!process.argv.includes('--self-test')){
 try{const answers=await lookup(TARGET,{all:true,family:4});if(!approvedMapAddress(TARGET,answers,''))console.log('Kent Rehberi DNS adresi genel erisime uygun degil. Kurum BT onayli sabit IP ile --approved-map-ip=... kullanilabilir.');}catch{}
}
const proxy=createEgressProxy({approvedPrivateMapIp:pin,generalWeb,report});
const address=await proxy.start();
const browser=createHeadlessBrowser({idleMs:15000,isolatedProxy:address,localSandbox:true,...(pin?{approvedPrivateMapOrigin:'https://kentrehberi.ankara.bel.tr'}:{})});
if(!browser.available){proxy.close();throw Error('Chrome, Edge veya Chromium bulunamadi.');}
console.log('Yerel Chromium sandbox, ekran ve tiklama testi yapiliyor...');
const startupTimeout=setTimeout(()=>{browser.shutdown();proxy.close();console.error('Yerel Chromium testi zaman asimina ugradi.');process.exit(1);},130000);
try{await verifyLocalBrowser(browser);console.log('Yerel Chromium testi basarili.');}
catch(error){proxy.close();const candidate=String(error?.code||error?.message||'');const code=/^(?:BROWSER|LOCAL|CDP)_[A-Z_]+$/.test(candidate)?candidate:'LOCAL_CHROMIUM_SELF_TEST_FAILED';console.error('Yerel Chromium testi basarisiz: '+code+'. Chrome/Edge ve kurumsal tarayici politikalari kontrol edilmeli.');process.exitCode=1;throw Error(code);}
finally{clearTimeout(startupTimeout);}
if(process.argv.includes('--self-test')){proxy.close();process.exit(0);}
const pairingCode=randomBytes(32).toString('hex');
const memoryCheck=()=>({pressure:freemem()<768*1024*1024});
const manager=createSessionManager({browser,memoryCheck,report,allowKeyboard:true,allowExercise:process.argv.includes('--handoff-test'),generalWeb,onStall:()=>{browser.shutdown();setTimeout(()=>process.exit(1),1000);}});
const local=createLocalBrowserServer({manager,pairingCode,available:()=>browser.available,port:LOCAL_BROWSER_PORT,source:SOURCE});
try{await local.start();}catch(error){browser.shutdown();proxy.close();throw error;}
console.log('Hafize Yerel Tarayici hazir. Sadece 127.0.0.1:'+LOCAL_BROWSER_PORT+' dinleniyor.');
console.log(generalWeb?'Genel web acik: yalniz herkese acik HTTPS siteleri; ozel ag ve yerel adresler kapali. Kapatmak icin --no-general-web.':'Genel web kapali (--no-general-web).');
console.log('Hafize tarayici panelinde Yerel motoru bagla dugmesine basin.');
console.log('Eslesme kodu (sadece bu oturum icin; kimseyle paylasmayin):');
console.log(pairingCode);
console.log('Kapatmak icin Ctrl+C. Mevcut Chrome profiliniz kullanilmaz.');
console.log('Yardimci surumu: '+(SOURCE??'okunamadi'));
if(!process.argv.includes('--no-version-check'))void checkCompanionVersion(SOURCE).then(line=>{if(line)console.log(line);});
const timer=setInterval(()=>void manager.reap(),15000);timer.unref();
const memoryTimer=setInterval(()=>{if(memoryCheck().pressure&&manager.snapshot().state!=='idle')manager.interruptMemory();},2000);memoryTimer.unref();
let stopping=false;
async function shutdown(){if(stopping)return;stopping=true;clearInterval(timer);clearInterval(memoryTimer);const deadline=setTimeout(()=>process.exit(0),5000);deadline.unref();try{await manager.dispose();}finally{browser.shutdown();proxy.close();await local.close().catch(()=>{});clearTimeout(deadline);}}
process.once('SIGINT',()=>void shutdown());process.once('SIGTERM',()=>void shutdown());
