import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {COMPANION_FILES,FINGERPRINT,WORKER_FILES,fingerprintOf,sourceFingerprint} from '../browser-worker/fingerprint.mjs';
import {classifyFetchError,expectedVersions,liveFailureMessage,readLiveVersions,versionLine} from '../browser-worker/version-check.mjs';
import {identifyPortHolder} from '../scripts/companion-port.mjs';
import http from 'node:http';
import {createLocalBrowserServer,LOCAL_BROWSER_ORIGINS} from '../browser-worker/local-server.mjs';
import {planCompanionUpdate} from '../scripts/companion-update-plan.mjs';
import {companionNote,companionState,parseEngineVersions} from '../public/typed/engine-versions.ts';
import {createRemoteBrowserClient} from './remote-browser-client.ts';

const root=new URL('..',import.meta.url).pathname;
describe('browser engine code hash',()=>{
  it('is the same for CRLF and LF checkouts and for any file order, and changes with the code',()=>{
    const files={'a.mjs':'x\ny\n','b.ts':'z\n'};
    const lf=fingerprintOf((f:string)=>files[f as keyof typeof files],['a.mjs','b.ts']);
    const crlf=fingerprintOf((f:string)=>files[f as keyof typeof files].replace(/\n/g,'\r\n'),['b.ts','a.mjs']);
    expect(lf).toMatch(FINGERPRINT);
    expect(crlf).toBe(lf);
    expect(fingerprintOf((f:string)=>f==='a.mjs'?'x\nY\n':files[f as keyof typeof files],['a.mjs','b.ts'])).not.toBe(lf);
    expect(fingerprintOf(()=>null,['a.mjs'])).toBeNull();
  });
  it('covers every file the cloud worker image copies and runs',()=>{
    const docker=readFileSync(new URL('../browser-worker/Dockerfile',import.meta.url),'utf8');
    const libLine=docker.split('\n').find(l=>l.includes('lib/headless-browser.ts'))!;
    const copiedLib=libLine.match(/lib\/[a-z-]+\.ts/g)!;
    for(const file of copiedLib)expect(WORKER_FILES).toContain(file);
    for(const file of WORKER_FILES)if(file.startsWith('browser-worker/'))expect(docker).toContain('browser-worker/*.mjs');
    expect(sourceFingerprint(root,WORKER_FILES)).toMatch(FINGERPRINT);
    expect(sourceFingerprint(root,COMPANION_FILES)).toMatch(FINGERPRINT);
  });
  it('the worker and the helper hash their own files the same way the app does',()=>{
    for(const f of ['../browser-worker/server.mjs','../browser-worker/local-companion.mjs'])expect(readFileSync(new URL(f,import.meta.url),'utf8')).toMatch(/sourceFingerprint\(fileURLToPath\(new URL\('\.\.',import\.meta\.url\)\),(WORKER|COMPANION)_FILES\)/);
    const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
    expect(server).toContain("worker:sourceFingerprint(ROOT,WORKER_FILES),companion:sourceFingerprint(ROOT,COMPANION_FILES)");
    expect(server).toContain("url.pathname === '/api/browser/versions'");
  });
});

describe('the helper version check',()=>{
  it('reads only well-formed values from the live app',async()=>{
    const ok=vi.fn(async()=>new Response(JSON.stringify({worker:'sha256:0123456789abcdef',companion:'sha256:fedcba9876543210',commit:'a'.repeat(40)})));
    expect(await expectedVersions(ok as unknown as typeof fetch)).toEqual({worker:'sha256:0123456789abcdef',companion:'sha256:fedcba9876543210',commit:'a'.repeat(40)});
    const bad=vi.fn(async()=>new Response(JSON.stringify({companion:'<script>',worker:1})));
    expect(await expectedVersions(bad as unknown as typeof fetch)).toEqual({worker:null,companion:null,commit:null});
    const down=vi.fn(async()=>{throw Error('offline');});
    expect(await expectedVersions(down as unknown as typeof fetch)).toBeNull();
  });
  it('says current, outdated or unknown, never current without a match',()=>{
    expect(versionLine('sha256:aaaaaaaaaaaaaaaa',{companion:'sha256:aaaaaaaaaaaaaaaa'})).toMatch(/guncel/);
    expect(versionLine('sha256:aaaaaaaaaaaaaaaa',{companion:'sha256:bbbbbbbbbbbbbbbb'})).toMatch(/ESKI SURUM/);
    expect(versionLine('sha256:aaaaaaaaaaaaaaaa',null)).toMatch(/karsilastirilamadi/);
    const expected=parseEngineVersions({companion:'sha256:aaaaaaaaaaaaaaaa'});
    expect(companionState('sha256:aaaaaaaaaaaaaaaa',expected)).toBe('current');
    expect(companionState(null,expected)).toBe('outdated');
    expect(companionState('sha256:aaaaaaaaaaaaaaaa',parseEngineVersions({companion:'bad'}))).toBe('unknown');
    expect(companionNote('unknown')).toBe('');
    expect(companionNote('outdated')).toContain('companion-update.mjs');
  });
  it('the helper reports its hash when it pairs, and only a well-formed one',async()=>{
    for(const [source,expected] of [['sha256:0123456789abcdef',{source:'sha256:0123456789abcdef'}],['nope',{}]] as const){
      const server=createLocalBrowserServer({manager:{execute:vi.fn()},pairingCode:'a'.repeat(64),port:0,source});
      const base=await server.start();
      try{
        const r=await fetch(base+'/v1/local',{method:'POST',headers:{Origin:LOCAL_BROWSER_ORIGINS[0]!,Authorization:'Bearer '+'a'.repeat(64),'Content-Type':'application/json','X-Browser-Scope':'b'.repeat(64)},body:JSON.stringify({op:'probe'})});
        expect(await r.json()).toEqual({ok:true,protocol:1,mode:'local-companion',...expected});
      }finally{await server.close();}
    }
  });
  it('the cloud worker health check passes its hash through',async()=>{
    const env={HAFIZE_BROWSER_WORKER_ORIGIN:'https://hafize-browser-worker.onrender.com',HAFIZE_BROWSER_WORKER_TOKEN:'c'.repeat(64)} as NodeJS.ProcessEnv;
    const fetcher=vi.fn(async()=>new Response(JSON.stringify({ok:true,mode:'isolated-browser-worker',protocol:2,commit:'d'.repeat(40),source:'sha256:0123456789abcdef'})));
    const client=createRemoteBrowserClient(env,fetcher as unknown as typeof fetch);
    expect(client.configured).toBe(true);
    expect((await client.health()).source).toBe('sha256:0123456789abcdef');
  });
});

describe('the helper updater',()=>{
  const base={branch:'main',dirty:false,running:false,local:'sha256:1111111111111111',remote:'sha256:2222222222222222',expected:'sha256:2222222222222222'};
  it('updates only when GitHub and the live app agree, the checkout is clean on main and the helper is stopped',()=>{
    expect(planCompanionUpdate(base).action).toBe('update');
    expect(planCompanionUpdate({...base,local:base.expected}).reason).toBe('CURRENT');
    expect(planCompanionUpdate({...base,expected:null}).reason).toBe('NO_LIVE_VERSION');
    expect(planCompanionUpdate({...base,branch:'feature'}).reason).toBe('NOT_MAIN');
    expect(planCompanionUpdate({...base,dirty:true}).reason).toBe('LOCAL_CHANGES');
    expect(planCompanionUpdate({...base,running:true}).reason).toBe('RUNNING');
    expect(planCompanionUpdate({...base,remote:'sha256:3333333333333333'}).reason).toBe('NOT_RELEASED');
  });
  it('undoes an update whose files do not hash to the release and never force-resets',()=>{
    const script=readFileSync(new URL('../scripts/companion-update.mjs',import.meta.url),'utf8');
    expect(script).toContain("git('merge','--ff-only','--quiet','origin/main')");
    expect(script).toContain("git('reset','--keep',before)");
    expect(script).not.toMatch(/reset['",\s]+--hard|push|--force/);
  });
});

describe('why the updater could not read the live version',()=>{
  const fail=(code:string,message='fetch failed')=>Object.assign(new TypeError(message),{cause:Object.assign(new Error('inner'),{code})});
  it('names TLS, timeout, DNS, refused connection, HTTP status and redirect apart',async()=>{
    expect(classifyFetchError(fail('UNABLE_TO_GET_ISSUER_CERT_LOCALLY'))).toEqual({kind:'TLS',code:'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'});
    expect(classifyFetchError(fail('SELF_SIGNED_CERT_IN_CHAIN')).kind).toBe('TLS');
    expect(classifyFetchError(new DOMException('The operation was aborted due to timeout','TimeoutError')).kind).toBe('TIMEOUT');
    expect(classifyFetchError(fail('UND_ERR_CONNECT_TIMEOUT')).kind).toBe('TIMEOUT');
    expect(classifyFetchError(Object.assign(new Error('Proxy response (403) !== 200 when HTTP Tunneling'),{name:'AbortError',code:'UND_ERR_ABORTED'}))).toEqual({kind:'PROXY',status:403});
    expect(classifyFetchError(Object.assign(new Error('This operation was aborted'),{name:'AbortError',code:'UND_ERR_ABORTED'})).kind).toBe('NETWORK');
    expect(classifyFetchError(fail('ENOTFOUND'))).toEqual({kind:'DNS',code:'ENOTFOUND'});
    expect(classifyFetchError(fail('ECONNREFUSED'))).toEqual({kind:'NETWORK',code:'ECONNREFUSED'});
    expect(classifyFetchError(new TypeError('fetch failed',{cause:new Error('unexpected redirect')}))).toEqual({kind:'HTTP',code:'REDIRECT'});
    const thrown=vi.fn(async()=>{throw fail('CERT_HAS_EXPIRED');});
    expect(await readLiveVersions(thrown as unknown as typeof fetch)).toEqual({versions:null,failure:{kind:'TLS',code:'CERT_HAS_EXPIRED'}});
    const down=vi.fn(async()=>new Response('no',{status:503}));
    expect(await readLiveVersions(down as unknown as typeof fetch)).toEqual({versions:null,failure:{kind:'HTTP',status:503}});
    const odd=vi.fn(async()=>new Response(JSON.stringify({companion:'old'})));
    expect((await readLiveVersions(odd as unknown as typeof fetch)).failure).toEqual({kind:'BAD_BODY'});
  });
  it('gives the Windows certificate store command for a TLS failure and never suggests turning TLS checks off',()=>{
    const tls={kind:'TLS',code:'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'};
    const win=liveFailureMessage(tls,{platform:'win32',node:'v24.11.0',systemCa:false});
    expect(win).toContain('node --use-system-ca scripts/companion-update.mjs');
    expect(win).toContain('Windows sertifika deposu');
    expect(liveFailureMessage(tls,{platform:'win32',node:'v24.11.0',systemCa:false,command:'node scripts/companion-update.mjs --check'})).toContain('node --use-system-ca scripts/companion-update.mjs --check');
    expect(liveFailureMessage(tls,{platform:'win32',node:'v20.11.0',systemCa:false})).toContain('Node 22.15 veya ustune');
    expect(liveFailureMessage(tls,{platform:'win32',node:'v22.14.0',systemCa:false})).toContain('Node 22.15 veya ustune');
    expect(liveFailureMessage(tls,{platform:'win32',node:'v22.15.0',systemCa:false})).not.toContain('Node 22.15 veya ustune');
    const withCa=liveFailureMessage(tls,{platform:'win32',node:'v24.11.0',systemCa:true});
    expect(withCa).toContain('BT biriminin onayli yontemini');
    expect(withCa).not.toContain('--use-system-ca');
    for(const failure of [tls,{kind:'TIMEOUT'},{kind:'DNS',code:'ENOTFOUND'},{kind:'HTTP',status:502},{kind:'HTTP',code:'REDIRECT'},{kind:'PROXY',status:403},{kind:'BAD_BODY'},{kind:'NETWORK',code:'ECONNRESET'}]){
      const text=liveFailureMessage(failure,{platform:'win32',node:'v24.11.0',systemCa:false});
      expect(text).toContain('Guncelleme yapilmadi');
      expect(text).not.toMatch(/NODE_TLS_REJECT_UNAUTHORIZED|rejectUnauthorized|--insecure|strict-ssl/i);
    }
    expect(liveFailureMessage({kind:'HTTP',status:502})).toContain('HTTP 502');
    expect(liveFailureMessage({kind:'TIMEOUT'})).toContain('zamaninda yanit vermedi');
    expect(versionLine('sha256:1111111111111111',null,{kind:'TIMEOUT'})).toMatch(/^Surum karsilastirilamadi\. .*zamaninda/);
    expect(versionLine('sha256:1111111111111111',null,{kind:'TIMEOUT'})).not.toContain('Guncelleme yapilmadi');
  });
  it('the plan carries the cause, tells a busy port from a running helper and never stops a program',()=>{
    const base={branch:'main',dirty:false,running:false,local:'sha256:1111111111111111',remote:'sha256:2222222222222222',expected:'sha256:2222222222222222'};
    const tls=planCompanionUpdate({...base,expected:null,liveFailure:{kind:'TLS',code:'SELF_SIGNED_CERT_IN_CHAIN'},messageOptions:{platform:'win32',node:'v24.11.0',systemCa:false}});
    expect(tls).toMatchObject({action:'stop',reason:'NO_LIVE_VERSION',cause:'TLS'});
    expect(tls.message).toContain('--use-system-ca');
    expect(planCompanionUpdate({...base,expected:null}).cause).toBe('UNKNOWN');
    expect(planCompanionUpdate({...base,running:true,portHolder:'other'}).reason).toBe('PORT_BUSY');
    const helper=planCompanionUpdate({...base,running:true,portHolder:'helper'});
    expect(helper.reason).toBe('RUNNING');
    expect(helper.message).toContain('Calisan yardimciyi kapatin');
    expect(helper.message).toContain('kendiliginden kapatilmaz');
    for(const f of ['../scripts/companion-update.mjs','../scripts/companion-update-plan.mjs','../scripts/companion-port.mjs','../browser-worker/version-check.mjs']){
      const text=readFileSync(new URL(f,import.meta.url),'utf8');
      expect(text).not.toMatch(/taskkill|process\.kill|\bkill\(|Stop-Process|pkill/);
      expect(text).not.toMatch(/rejectUnauthorized|NODE_TLS_REJECT_UNAUTHORIZED/);
      expect(text).not.toMatch(/pairingCode|Authorization/);
    }
  });
  it('tells a Hafize helper on the port from another program and from a free port, without a pairing code',async()=>{
    const server=createLocalBrowserServer({manager:{execute:vi.fn()},pairingCode:'a'.repeat(64),port:0});
    const port=Number(new URL(await server.start()).port);
    try{expect(await identifyPortHolder(port)).toBe('helper');}finally{await server.close();}
    // Parallel test files may take a freed port at once, so a few fresh closed ports are tried.
    const closedPort=async()=>{const s=http.createServer();await new Promise<void>(r=>s.listen(0,'127.0.0.1',()=>r()));const p=(s.address() as {port:number}).port;await new Promise(r=>s.close(r));return p;};
    let free=false;for(let i=0;i<5&&!free;i++)free=await identifyPortHolder(await closedPort())==='free';
    expect(free).toBe(true);
    const other=http.createServer((_q,r)=>{r.writeHead(200);r.end('hello');});
    await new Promise<void>(r=>other.listen(0,'127.0.0.1',()=>r()));
    try{expect(await identifyPortHolder((other.address() as {port:number}).port)).toBe('other');}finally{await new Promise(r=>other.close(r));}
  });
});
