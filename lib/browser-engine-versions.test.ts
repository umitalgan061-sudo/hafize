import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {COMPANION_FILES,FINGERPRINT,WORKER_FILES,fingerprintOf,sourceFingerprint} from '../browser-worker/fingerprint.mjs';
import {expectedVersions,versionLine} from '../browser-worker/version-check.mjs';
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
