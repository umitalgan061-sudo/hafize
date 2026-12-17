// Headless Chrome over the DevTools protocol, shared by web_page_render (JavaScript-heavy pages)
// and diagram_render (Mermaid / Vega-Lite / Graphviz -> SVG/PNG). One browser process is reused and
// shut down when idle. When guardNetwork is on, every request the page makes is intercepted and
// only public internet addresses are allowed, so a page cannot reach the LAN or this machine.
import { browserStartMinFreeBytes, containerMemoryHeadroom, type MemoryHeadroom } from './memory-headroom.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { isPublicAddress } from './web-tools.ts';

const CANDIDATES = [
  process.env.HAFIZE_CHROME_PATH || '',
  ...(process.platform==='win32'&&process.env.LOCALAPPDATA?[join(process.env.LOCALAPPDATA,'Google','Chrome','Application','chrome.exe')]:[]),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];

export function findBrowser(): string | null {
  return CANDIDATES.find((path) => path && existsSync(path)) || null;
}

/** Chrome on Windows is a GUI executable and may not print a DevTools
 * announcement to the inherited stderr pipe. Its fresh profile's
 * DevToolsActivePort file is the authoritative alternative. */
export function parseDevToolsActivePort(value: string): string | null {
  const parts=value.trim().split(/\r?\n/);
  if(parts.length!==2||!/^\d{1,5}$/.test(parts[0]!)||!/^\/devtools\/browser\/[a-f0-9-]{36}$/i.test(parts[1]!))return null;
  const port=Number(parts[0]);
  return port>0&&port<=65535?'ws://127.0.0.1:'+port+parts[1]:null;
}
export function parseDevToolsAnnouncement(value:string):string|null{
  const match=value.match(/DevTools listening on (ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d{1,5}\/devtools\/browser\/[a-f0-9-]{36})(?:\s|$)/i);
  if(!match)return null;
  try{const url=new URL(match[1]!);return Number(url.port)>0&&Number(url.port)<=65535?url.href:null;}catch{return null;}
}
export function waitForDevToolsEndpoint(process:ChildProcess,profile:string,timeoutMs=15000):Promise<string>{
  return new Promise((resolve,reject)=>{
    let buffer='',settled=false;
    let timer:ReturnType<typeof setTimeout>|undefined,poll:ReturnType<typeof setInterval>|undefined;
    const failure=(code:string)=>Object.assign(Error(code),{code,status:503});
    const finish=(error:Error|null,value?:string)=>{
      if(settled)return;settled=true;
      clearTimeout(timer);clearInterval(poll);
      process.stderr?.off('data',onData);process.stderr?.resume();process.off('exit',onExit);
      // Keep the one-shot error listener until child exit to avoid an
      // unhandled late spawn error. Never print raw browser logs or paths.
      if(error)reject(error);else resolve(value!);
    };
    const inspect=()=>{try{const value=parseDevToolsActivePort(readFileSync(join(profile,'DevToolsActivePort'),'utf8'));if(value)finish(null,value);}catch{/* File may not exist or be fully written yet. */}};
    const onData=(chunk:Buffer)=>{buffer=(buffer+chunk.toString('utf8')).slice(-8192);const value=parseDevToolsAnnouncement(buffer);if(value)finish(null,value);};
    const onExit=()=>finish(failure('BROWSER_EXITED'));
    process.stderr?.on('data',onData);
    process.once('error',()=>finish(failure('BROWSER_START_FAILED')));
    process.once('exit',onExit);
    timer=setTimeout(()=>finish(failure('BROWSER_START_TIMEOUT')),timeoutMs);
    poll=setInterval(inspect,150);
    inspect();
    if(process.exitCode!==null||process.signalCode!==null)onExit();
  });
}

// Windows Chromium needs genuine Windows profile and system environment
// locations to initialize sandbox/COM. The browser's actual browsing profile
// remains the explicitly passed new --user-data-dir, not the user's profile.
export function isolatedBrowserEnv(env:NodeJS.ProcessEnv,profile:string,platform:NodeJS.Platform):NodeJS.ProcessEnv{
  if(platform!=='win32')return {PATH:env.PATH||'/usr/bin:/bin',HOME:profile,TMPDIR:tmpdir(),LANG:'C.UTF-8'};
  const allowed=new Set(['path','pathext','systemroot','windir','systemdrive','comspec','temp','tmp','userprofile','localappdata','appdata','programfiles','programfiles(x86)','programw6432','programdata','commonprogramfiles','commonprogramfiles(x86)','commonprogramw6432','homedrive','homepath','username','userdomain','public','allusersprofile','number_of_processors','processor_architecture','processor_identifier','processor_level','processor_revision','os','sessionname','logonserver']);
  const result:NodeJS.ProcessEnv={};
  for(const [key,value] of Object.entries(env))if(allowed.has(key.toLowerCase())&&typeof value==='string')result[key]=value;
  return result;
}

type Pending = { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
type Listener = (method: string, params: Record<string, unknown>, sessionId?: string) => void;

export interface PageSession {
  send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  evaluate<T = unknown>(expression: string): Promise<T>;
  waitForLoad(timeoutMs: number): Promise<boolean>;
  close(): Promise<void>;
  /** How many requests the network guard refused on this page so far. */
  blockedRequests?(): number;
}

async function hostIsPublic(hostname: string): Promise<boolean> {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (net.isIP(host)) return isPublicAddress(host);
  try {
    const addresses = await lookup(host, { all: true });
    return addresses.length > 0 && addresses.every((entry) => isPublicAddress(entry.address));
  } catch { return false; }
}

/** The owner's computer gets one fresh start after a startup timeout; the server never retries (memory). */
export function retryableStart(error:unknown,localSandbox:boolean):boolean{
  if(!localSandbox)return false;
  const code=String((error as {code?:unknown})?.code||(error as Error)?.message||'');
  return code==='BROWSER_START_TIMEOUT'||code==='BROWSER_CONNECT_TIMEOUT';
}

export function createHeadlessBrowser({ idleMs = 60_000, isolatedProxy, localSandbox = false, approvedPrivateMapOrigin, headroom = () => containerMemoryHeadroom(), minFreeBytes = browserStartMinFreeBytes(process.env.HAFIZE_BROWSER_MIN_FREE_MB) }: { readonly idleMs?: number; readonly isolatedProxy?: string; readonly localSandbox?: boolean; readonly approvedPrivateMapOrigin?: 'https://kentrehberi.ankara.bel.tr'; readonly headroom?: () => MemoryHeadroom | null; readonly minFreeBytes?: number } = {}) {
  if(approvedPrivateMapOrigin&&(!localSandbox||!isolatedProxy||approvedPrivateMapOrigin!=='https://kentrehberi.ankara.bel.tr'))throw Error('LOCAL_MAP_ORIGIN_INVALID');
  if(localSandbox&&!isolatedProxy)throw Error('LOCAL_BROWSER_PROXY_REQUIRED');
  if(isolatedProxy && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(isolatedProxy)) throw Error('BROWSER_PROXY_INVALID');
  let child: ChildProcess | null = null;
  let socket: WebSocket | null = null;
  let profile = '';
  let nextId = 0;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let starting: Promise<void> | null = null;
  let openPages = 0;
  let browserEpoch=0;
  const pending = new Map<number, Pending>();
  const listeners = new Set<Listener>();

  function shutdown(): void {
    browserEpoch++;openPages=0;
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    try { socket?.close(); } catch {}
    socket = null;
    if (child && child.exitCode === null) child.kill();
    child = null;
    for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(new Error('BROWSER_CLOSED')); }
    pending.clear();listeners.clear();
    if (profile) { try { rmSync(profile, { recursive: true, force: true }); } catch {} profile = ''; }
  }

  function scheduleIdle(): void {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!openPages) shutdown(); }, idleMs);
    idleTimer.unref?.();
  }

  async function start(): Promise<void> {
    if (socket && socket.readyState === WebSocket.OPEN) return;
    if (starting) return starting;
    // A disconnected CDP socket does not mean the previous Chrome process died.
    // Never start a second process while retaining the first profile/process.
    if(child||socket||profile)shutdown();
    const launch = async () => {
      // A memory-limited container (Render Free: 512 MB for everything) must keep the API alive:
      // refuse to start Chromium when there is not enough room instead of being killed with it.
      if (!localSandbox) {
        const room = headroom();
        if (room && room.freeBytes < minFreeBytes) throw Object.assign(new Error('BROWSER_MEMORY_PRESSURE'), { code: 'BROWSER_MEMORY_PRESSURE', status: 503 });
      }
      const executable = findBrowser();
      if (!executable) throw Object.assign(new Error('BROWSER_NOT_FOUND'), { code: 'BROWSER_NOT_FOUND', status: 503 });
      profile = mkdtempSync(join(tmpdir(), 'hafize-headless-'));
      // Lean flags for server-side browsing: one renderer, a capped JS heap, no GPU or background work.
      // One renderer only: Chromium otherwise wants a separate process for a sandboxed srcdoc frame,
      // and under the one-process limit such a page closed the whole browser (seen in CI).
      const leanArgs=localSandbox?[]:['--renderer-process-limit=1','--js-flags=--max-old-space-size=128','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-breakpad','--disable-features=Translate,BackForwardCache,MediaRouter,OptimizationHints,IsolateSandboxedIframes'];
      const isolatedArgs=isolatedProxy?['--renderer-process-limit=2','--disable-extensions','--disable-default-apps','--disable-accelerated-video-decode','--disable-accelerated-video-encode','--disable-breakpad','--disable-crash-reporter','--disable-features=Translate,BackForwardCache,MediaRouter,OptimizationHints,WebRtcHideLocalIpsWithMdns','--proxy-server='+isolatedProxy,'--proxy-bypass-list=<-loopback>','--disable-quic','--disable-background-networking','--disable-component-update','--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']:[];
      child = spawn(executable, [...leanArgs,...isolatedArgs,'--headless=new', ...(localSandbox?[]:['--no-sandbox']), '--disable-dev-shm-usage', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', ...(localSandbox&&process.platform==='win32'?['--enable-logging=stderr']:[]), `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--mute-audio', '--hide-scrollbars', '--window-size=1280,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, ...(localSandbox&&process.platform==='win32'?{detached:true}:{}), ...(isolatedProxy?{env:isolatedBrowserEnv(process.env,profile,process.platform)}:{}) });
      const wsUrl = await waitForDevToolsEndpoint(child,profile,localSandbox?30000:15000);
      const connection = new WebSocket(wsUrl);
      socket = connection;
      await new Promise<void>((resolve, reject) => {
        // A cold Windows sandboxed Chromium can take well over 5 s to accept the DevTools socket
        // after it printed the endpoint (seen on CI runners); the server keeps its short limit.
        const timer=setTimeout(()=>reject(new Error('BROWSER_CONNECT_TIMEOUT')),localSandbox?20000:5000);
        const finish=(error?:Error)=>{clearTimeout(timer);error?reject(error):resolve();};
        connection.addEventListener('open', () => finish(), { once: true });
        connection.addEventListener('error', () => finish(new Error('BROWSER_CONNECT_FAILED')), { once: true });
        connection.addEventListener('close', () => finish(new Error('BROWSER_CLOSED')), { once: true });
      });
      connection.addEventListener('message', (event) => {
        if(socket!==connection)return;
        let parsed:unknown;try{parsed=JSON.parse(String(event.data));}catch{return;}
        if(!parsed||typeof parsed!=='object')return;
        const message = parsed as { id?: number; result?: Record<string, unknown>; error?: { message?: string }; method?: string; params?: Record<string, unknown>; sessionId?: string };
        if (message.id !== undefined && pending.has(message.id)) {
          const entry = pending.get(message.id)!;
          pending.delete(message.id);
          clearTimeout(entry.timer);
          if (message.error) entry.reject(new Error(String(message.error.message || 'CDP_ERROR'))); else entry.resolve(message.result || {});
        } else if (message.method) {
          for (const listener of listeners) listener(message.method, message.params || {}, message.sessionId);
        }
      });
      connection.addEventListener('close', () => { if(socket!==connection)return; socket=null; for(const entry of pending.values()){clearTimeout(entry.timer);entry.reject(new Error('BROWSER_CLOSED'));} pending.clear(); });
      // Popups (target=_blank, window.open) are new targets nobody attached to:
      // they would run without the page's network guard and out of sight.
      // Discovery lets each page close its own popups at once (see openPage).
      await rawSend('Target.setDiscoverTargets', { discover: true }).catch(() => {});
    };
    starting = (async () => {
      try { await launch(); }
      catch (error) {
        if (!retryableStart(error, localSandbox)) throw error;
        // A cold sandboxed Chromium on the owner's computer sometimes never
        // announces DevTools (seen on Windows runners). One fresh try with a
        // new profile; the old process is killed first.
        shutdown();
        await launch();
      }
    })();
    try { await starting; } catch (error) { shutdown(); throw error; } finally { starting = null; }
  }

  function rawSend(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const connection=socket;
    if (!connection||connection.readyState!==WebSocket.OPEN) return Promise.reject(new Error('BROWSER_CLOSED'));
    const id = ++nextId;
    const limit=isolatedProxy?(method==='Page.navigate'?16000:method==='Target.disposeBrowserContext'?3000:8000):30000;
    return new Promise((resolve, reject) => {
      const timer=setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(Object.assign(new Error('CDP_TIMEOUT'),{code:'BROWSER_COMMAND_TIMEOUT',status:504})); } },limit);timer.unref?.();
      pending.set(id, { resolve, reject,timer });
      try{connection.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));}
      catch(error){clearTimeout(timer);pending.delete(id);reject(error);}
    });
  }

  /** Opens a fresh page (own browser context, so cookies never leak between pages). */
  async function openPage({ guardNetwork = true, width = 1280, height = 900, mobile = false, onPopup }: { readonly guardNetwork?: boolean; readonly width?: number; readonly height?: number; readonly mobile?: boolean; readonly onPopup?: (url: string) => void } = {}): Promise<PageSession> {
    await start();
    openPages += 1;
    const pageEpoch=browserEpoch;
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    let contextId:unknown;
    let popupListener: Listener | null = null;
    let stopPopups = () => {};
    try {
    const { browserContextId } = await rawSend('Target.createBrowserContext', { disposeOnDetach: true });
    contextId=browserContextId;
    const { targetId } = await rawSend('Target.createTarget', { url: 'about:blank', browserContextId });
    // Every other page target in this page's own context is a popup it opened.
    // It is closed at once; its address (once known) goes to onPopup, which may
    // reopen it as a guarded page. A popup is never kept as an unguarded target.
    const popups = new Map<string, ReturnType<typeof setTimeout> | null>();
    let reported = 0;
    const dropPopup = (id: string, url: string) => {
      if (!popups.has(id) || popups.get(id) === null) return;
      clearTimeout(popups.get(id)!); popups.set(id, null);
      void rawSend('Target.closeTarget', { targetId: id }).catch(() => {});
      if (url && onPopup && reported < 20) { reported += 1; try { onPopup(url); } catch {} }
    };
    popupListener = (method, params, eventSession) => {
      if (eventSession || (method !== 'Target.targetCreated' && method !== 'Target.targetInfoChanged')) return;
      const info = params.targetInfo as { targetId?: unknown; type?: unknown; url?: unknown; browserContextId?: unknown } | undefined;
      if (!info || info.type !== 'page' || info.browserContextId !== browserContextId || typeof info.targetId !== 'string' || info.targetId === targetId) return;
      const id = info.targetId;
      const url = typeof info.url === 'string' && info.url && info.url !== 'about:blank' ? info.url.slice(0, 2048) : '';
      if (!popups.has(id)) {
        if (popups.size > 50) { void rawSend('Target.closeTarget', { targetId: id }).catch(() => {}); return; }
        // Give the popup a moment to name its address, then close it regardless.
        const timer = setTimeout(() => dropPopup(id, ''), 1500); timer.unref?.();
        popups.set(id, timer);
      }
      if (url) dropPopup(id, url);
    };
    listeners.add(popupListener);
    stopPopups = () => { if (popupListener) listeners.delete(popupListener); for (const timer of popups.values()) if (timer) clearTimeout(timer); };
    const { sessionId } = await rawSend('Target.attachToTarget', { targetId, flatten: true }) as { sessionId: string };
    const connection=socket;
    const send = (method: string, params: Record<string, unknown> = {}) => connection&&socket===connection?rawSend(method, params, sessionId):Promise.reject(new Error('BROWSER_CLOSED'));
    await send('Page.enable');
    await send('Runtime.enable');
    // Retain the same CSS viewport and interaction coordinates. A smaller
    // backing surface lowers screenshot and map texture pressure on the worker.
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: isolatedProxy&&!localSandbox?0.8:1, mobile });
    let listener: Listener | null = null;
    let blocked = 0;
    if (guardNetwork) {
      await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
      listener = (method, params, eventSession) => {
        if (method !== 'Fetch.requestPaused' || eventSession !== sessionId) return;
        const requestId = String(params.requestId);
        const url = String((params.request as { url?: string })?.url || '');
        void (async () => {
          let allowed = false;
          try {
            const parsed = new URL(url);
            allowed = parsed.protocol === 'data:' || parsed.protocol === 'blob:' || ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && (!parsed.port || ['80', '443'].includes(parsed.port)) && (Boolean(approvedPrivateMapOrigin&&parsed.origin===approvedPrivateMapOrigin&&!parsed.username&&!parsed.password)||await hostIsPublic(parsed.hostname)));
          } catch { allowed = false; }
          if(!allowed)blocked+=1;
          if(socket===connection)await rawSend(allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest', allowed ? { requestId } : { requestId, errorReason: 'BlockedByClient' }, sessionId).catch(() => {});
        })();
      };
      listeners.add(listener);
    }
    const loadWaiters = new Set<() => void>();
    let closed=false;
    return {
      send,
      blockedRequests: () => blocked,
      waitForLoad(timeoutMs: number): Promise<boolean> {
        return new Promise(resolve => {
          const finish = (observed: boolean) => { clearTimeout(timer); listeners.delete(onLoad); loadWaiters.delete(cancel); resolve(observed); };
          const cancel = () => finish(false);
          const onLoad: Listener = (method, _params, eventSession) => { if (method === 'Page.loadEventFired' && eventSession === sessionId) finish(true); };
          const timer = setTimeout(cancel, timeoutMs);
          loadWaiters.add(cancel);
          listeners.add(onLoad);
        });
      },
      async evaluate<T>(expression: string): Promise<T> {
        const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }) as { result?: { value?: unknown }; exceptionDetails?: { exception?: { description?: string }; text?: string } };
        if (result.exceptionDetails) throw new Error(String(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'EVALUATION_FAILED').slice(0, 300));
        return result.result?.value as T;
      },
      async close() {
        if(closed)return;closed=true;
        for(const cancel of loadWaiters) cancel();
        if (listener) listeners.delete(listener);
        stopPopups();
        if(socket===connection)await rawSend('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
        if(pageEpoch===browserEpoch){openPages = Math.max(0, openPages - 1);scheduleIdle();}
      }
    };
    } catch(error) {
      stopPopups();
      if(pageEpoch===browserEpoch){if(contextId) await rawSend('Target.disposeBrowserContext',{browserContextId:contextId}).catch(()=>{});
      openPages=Math.max(0,openPages-1);scheduleIdle();}throw error;
    }
  }

  /** Waits for Page.loadEventFired on the given session (or the timeout). */
  function waitForLoad(timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, timeoutMs);
      function done() { clearTimeout(timer); listeners.delete(listener); resolve(); }
      const listener: Listener = (method) => { if (method === 'Page.loadEventFired') done(); };
      listeners.add(listener);
    });
  }

  return Object.freeze({ openPage, waitForLoad, shutdown, get available() { return Boolean(findBrowser()); }, get running() { return Boolean(child && child.exitCode === null); } });
}
export type HeadlessBrowser = ReturnType<typeof createHeadlessBrowser>;
