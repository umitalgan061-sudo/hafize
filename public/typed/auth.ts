import {startOwnerDevicePanel} from './owner-device-panel.ts';
import {createSessionFailureGate} from './session-failure-gate.ts';
import {resolveAdminMenu,type AdminMenuState} from './admin-menu-policy.ts';
interface AuthState { required:boolean; authenticated:boolean; googleEnabled:boolean; keyEnabled:boolean; csrf:string; loading:Promise<AuthState>|null; modal:AuthModal|null; }
interface AuthModal { backdrop:HTMLDivElement; form:HTMLFormElement; input:HTMLInputElement; error:HTMLElement; }
type AuthFetch=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>;
interface AuthPublicApi { readonly ready:Promise<AuthState>; readonly login:()=>void; readonly ensureAuthenticated:()=>Promise<void>; readonly state:()=>{readonly required:boolean;readonly authenticated:boolean}; readonly fetch:AuthFetch; }
const rawFetch:AuthFetch=globalThis.fetch.bind(globalThis);
const state:AuthState={required:false,authenticated:false,googleEnabled:false,keyEnabled:true,csrf:'',loading:null,modal:null};
// A single promise waits for the user's explicit login; don't poll the session
// every 200ms while the user is typing their access key.
let loginWaiter:Promise<void>|null=null;
let resolveLogin:(()=>void)|null=null;
function waitForLogin():Promise<void>{
  if(state.authenticated)return Promise.resolve();
  if(!loginWaiter)loginWaiter=new Promise<void>((resolve)=>{
    resolveLogin=()=>{loginWaiter=null;resolveLogin=null;resolve();};
  });
  return loginWaiter;
}
const AUTH_PATHS=new Set(['/api/auth/session','/api/auth/login','/api/auth/logout','/api/auth/google/start','/api/auth/google/callback']);
// Render Free cold starts take 30-60 s; a 5 s budget made every wake-up look like a
// permanent session failure (audit finding 5). Retry transient failures with backoff.
const SESSION_TIMEOUT_MS=20000;
const SESSION_RETRY_DELAYS_MS=[2000,5000,15000,30000];
let sessionRetryIndex=0,sessionRetryTimer:ReturnType<typeof setTimeout>|null=null;
const sessionFailure=createSessionFailureGate();
function scheduleSessionRetry(){
 if(sessionRetryTimer||sessionRetryIndex>=SESSION_RETRY_DELAYS_MS.length)return;
 const delay=Math.max(SESSION_RETRY_DELAYS_MS[sessionRetryIndex++],sessionFailure.remaining());
 sessionRetryTimer=globalThis.setTimeout(()=>{sessionRetryTimer=null;if(typeof document!=='undefined'&&document.hidden)return;void refresh().catch(()=>{});},delay);
}

function apiPath(value:RequestInfo|URL):boolean{try{const u=new URL(typeof value==='string'?value:value instanceof URL?value.toString():value.url,location.href);return u.origin===location.origin&&u.pathname.startsWith('/api/');}catch{return false;}}
function authPath(value:RequestInfo|URL):boolean{try{const u=new URL(typeof value==='string'?value:value instanceof URL?value.toString():value.url,location.href);return AUTH_PATHS.has(u.pathname);}catch{return false;}}
function openModal():AuthModal{
 if(state.modal)return state.modal;
 const style=document.createElement('style');style.textContent='.hafize-auth-backdrop{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:20px;background:rgba(16,20,25,.46);backdrop-filter:blur(10px)}.hafize-auth-card{width:min(420px,100%);box-sizing:border-box;border:1px solid rgba(120,125,130,.24);border-radius:24px;padding:26px;background:var(--panel,#fff);box-shadow:0 24px 80px rgba(0,0,0,.22)}.hafize-auth-card h2{margin:0 0 8px}.hafize-auth-card p{margin:0 0 18px;opacity:.72;line-height:1.5}.hafize-auth-card label{display:block;font-size:13px;font-weight:700;margin-bottom:8px}.hafize-auth-card input{width:100%;box-sizing:border-box;border:1px solid rgba(120,125,130,.35);border-radius:14px;padding:12px 14px;background:transparent;color:inherit}.hafize-auth-card button{width:100%;margin-top:14px;border:0;border-radius:14px;padding:12px;font-weight:700;cursor:pointer}.hafize-auth-error{min-height:20px;margin-top:10px;font-size:13px;color:#a52323}';document.head.append(style);
 const backdrop=document.createElement('div');backdrop.className='hafize-auth-backdrop';
 const form=document.createElement('form');form.className='hafize-auth-card';form.setAttribute('aria-label','Hafize giriş');form.autocomplete='off';
 const heading=document.createElement('h2');heading.textContent="Hafize'ye giriş";
 const copy=document.createElement('p');copy.textContent='Bu Hafize sunucusu korunuyor. Erişim anahtarın kalıcı olarak tarayıcıya kaydedilmez.';
 const label=document.createElement('label');label.htmlFor='hafizeAuthToken';label.textContent='Erişim anahtarı';
 const input=document.createElement('input');input.id='hafizeAuthToken';input.type='password';input.minLength=32;input.autocomplete='current-password';input.required=true;
 const error=document.createElement('div');error.className='hafize-auth-error';error.setAttribute('role','alert');
 const submit=document.createElement('button');submit.type='submit';submit.textContent='Giriş yap';
 const google=document.createElement('button');google.type='button';google.textContent='Google ile giriş yap';google.style.cssText='background:var(--premium-surface,#fff);color:inherit;border:1px solid var(--premium-line,#777);';
 google.addEventListener('click',()=>location.assign('/api/auth/google/start'));
 const keyPanel=document.createElement('div');keyPanel.append(label,input,submit);
 if(state.googleEnabled){
  copy.textContent='Google hesabınla giriş yap. Gmail adresin, giriş ve kullanım etkinliklerin ile son 30 gündeki tarayıcı giriş özetin Hafize yöneticisine görünür.';
  if(state.keyEnabled){const fallback=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Alternatif giriş';fallback.append(summary,keyPanel);form.append(heading,copy,google,error,fallback);}
  else{input.required=false;form.append(heading,copy,google,error);}
 }else form.append(heading,copy,keyPanel,error);
 const query=new URL(location.href);const failure=query.searchParams.get('login_error');
 if(failure){error.textContent=failure==='account'?'Bu Google hesabı Hafize için yetkilendirilmemiş.':'Google girişi tamamlanamadı. Yeniden dene.';query.searchParams.delete('login_error');history.replaceState(history.state,'',query.pathname+query.search+query.hash);}
 backdrop.append(form);document.body.append(backdrop);
 const modal:AuthModal={backdrop,form,input,error};state.modal=modal;
 form.addEventListener('submit',async(event)=>{event.preventDefault();if(!state.keyEnabled)return;error.textContent='';form.setAttribute('aria-busy','true');try{
   const response=await rawFetch('/api/auth/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({token:input.value})});
   const payload=await response.json().catch(()=>({}));
   if(!response.ok||payload.authenticated!==true)throw new Error(typeof payload.error==='string'?payload.error:'AUTH_REQUIRED');
   sessionFailure.clear();setAdminMenu(false);state.authenticated=true;state.csrf=typeof payload.csrf==='string'?payload.csrf:'';input.value='';backdrop.remove();state.modal=null;resolveLogin?.();
 }catch(loginError){error.textContent=loginError instanceof Error&&loginError.message==='AUTH_REQUIRED'?'Erişim anahtarı geçersiz.':'Giriş yapılamadı. Sunucu bağlantısını kontrol et.';
 }finally{form.removeAttribute('aria-busy');if(state.modal)input.focus();}});
 return modal;
}
const openLogin=()=>{const value=openModal();if(!document.body.contains(value.backdrop))document.body.append(value.backdrop);(state.googleEnabled?value.form.querySelector('button'):value.input)?.focus();};
let adminMenuState:AdminMenuState='checking';
function paintAdminMenu(){
 const visible=adminMenuState==='authorized';
 const node=document.getElementById('accountAdminLink');if(node)node.hidden=!visible;
 const googleLink=document.getElementById('accountGoogleLink'),googleLabel=document.getElementById('accountGoogleLabel');
 if(googleLink){googleLink.hidden=!state.googleEnabled||visible||state.authenticated&&adminMenuState!=='verification-required';}
 if(googleLabel)googleLabel.textContent='Google ile giriş yap';
 const recovery=document.getElementById('settingsGoogleReverify');if(recovery)recovery.hidden=!(adminMenuState==='verification-required'||(state.googleEnabled&&!state.authenticated));
 const status=document.getElementById('settingsAdminStatus');
 if(status)status.textContent=adminMenuState==='authorized'?'Yönetici hesabı doğrulandı.':adminMenuState==='not-authorized'?'Bu oturum için yönetim yetkisi bulunmuyor.':adminMenuState==='verification-required'?'Google hesabı doğrulaması yenilenmeli. Hesabınla yeniden giriş yap.':adminMenuState==='unavailable'?'Hesap yetkisi doğrulanamadı. Yenilemeyi deneyin.':'Hesap yetkisi doğrulanıyor…';
}
function setAdminMenu(visible:boolean,unavailable=false){adminMenuState=visible?'authorized':unavailable?'unavailable':'not-authorized';paintAdminMenu();}
function verifyAdminMenu(payload:unknown){adminMenuState=resolveAdminMenu(payload);paintAdminMenu();}
async function refresh():Promise<AuthState>{
 if(state.loading)return state.loading;
 if(sessionFailure.remaining()>0){state.required=true;state.authenticated=false;state.csrf='';throw new Error('AUTH_SESSION_FAILED');}
 const controller=new AbortController();
 const timeout=globalThis.setTimeout(()=>controller.abort(new DOMException('Session request timeout','TimeoutError')),SESSION_TIMEOUT_MS);
 const pending=(async()=>{const response=await rawFetch('/api/auth/session',{credentials:'same-origin',headers:{Accept:'application/json'},cache:'no-store',signal:controller.signal});if(!response.ok){const failure=await response.json().catch(()=>null);sessionFailure.fail(response.status,failure?.error,response.headers.get('Retry-After'));state.required=true;state.authenticated=false;state.csrf='';if(failure?.error==='ACCOUNT_SESSION_UNAVAILABLE'||failure?.error==='ACCOUNT_POLICY_UNAVAILABLE'){state.googleEnabled=failure.googleEnabled===true;state.keyEnabled=failure.keyEnabled===true;
 if(failure.error==='ACCOUNT_SESSION_UNAVAILABLE'&&state.googleEnabled){
   openLogin();
   const modal=openModal();
   modal.error.textContent='Önceki oturum geri yüklenemedi. Google ile yeniden giriş yap veya bağlantıyı tekrar dene.';
   if(!modal.form.querySelector('[data-session-retry]')){
     const retry=document.createElement('button');
     retry.type='button';retry.dataset.sessionRetry='true';retry.textContent='Tekrar dene';
     retry.onclick=()=>{if(sessionFailure.remaining()>0){modal.error.textContent='Hesap deposu geçici olarak erişilemiyor. '+Math.ceil(sessionFailure.remaining()/1000)+' saniye sonra tekrar dene.';return;}void refresh().catch(()=>{});};modal.form.append(retry);
   }
 }}throw new Error('AUTH_SESSION_FAILED');}const payload=await response.json();sessionFailure.clear();state.required=Boolean(payload?.required);state.authenticated=Boolean(payload?.authenticated);state.googleEnabled=payload?.googleEnabled===true;state.keyEnabled=payload?.keyEnabled!==false;state.csrf=typeof payload?.csrf==='string'?payload.csrf:'';verifyAdminMenu(payload);if(state.authenticated&&state.modal){state.modal.backdrop.remove();state.modal=null;resolveLogin?.();}if(payload?.admin===true){try{startOwnerDevicePanel();}catch{console.warn('Cihaz paneli başlatılamadı.');}}if(payload?.member===true&&location.pathname!=='/member.html')location.replace('/member.html');return state;})();
 state.loading=pending;
 try{const value=await pending;sessionRetryIndex=0;return value;}catch(error){state.required=true;state.authenticated=false;state.csrf='';setAdminMenu(false,true);scheduleSessionRetry();throw error;}finally{globalThis.clearTimeout(timeout);if(state.loading===pending)state.loading=null;}
}
async function ensureAuth():Promise<void>{
  try{await refresh();}
  catch{
    // An unreachable auth server is NOT evidence that authentication is
    // disabled. Fail closed instead of attempting a protected request.
    state.authenticated=false;state.csrf='';
    throw new Error('AUTH_SESSION_FAILED');
  }
  if(!state.required||state.authenticated)return;
  openLogin();
  await waitForLogin();
}
async function hafizeFetch(input:RequestInfo|URL,init:RequestInit={}){if(!apiPath(input)||authPath(input))return rawFetch(input,init);await ensureAuth();const next:RequestInit={...init,credentials:'same-origin'};const method=String(init.method||(input instanceof Request?input.method:'GET')).toUpperCase();if(!['GET','HEAD'].includes(method)){const headers=new Headers(next.headers||{});if(state.csrf)headers.set('X-Hafize-CSRF',state.csrf);next.headers=headers;}let response=await rawFetch(input,next);if(response.status!==401)return response;state.authenticated=false;state.csrf='';setAdminMenu(false);await ensureAuth();if(!['GET','HEAD'].includes(method)){const headers=new Headers(next.headers||{});if(state.csrf)headers.set('X-Hafize-CSRF',state.csrf);next.headers=headers;}return rawFetch(input,next);}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){sessionRetryIndex=0;void refresh().catch(()=>{});}});
window.addEventListener('pageshow',()=>{void refresh().catch(()=>{});});
window.addEventListener('hafize:settings-admin-ready',()=>paintAdminMenu());
window.addEventListener('hafize:refresh-admin-session',()=>{adminMenuState='checking';paintAdminMenu();void refresh().catch(()=>{});});
document.getElementById('sidebarToggle')?.addEventListener('click',()=>{void refresh().catch(()=>{});},true);
const sidebar=document.getElementById('sidebar');
if(sidebar&&typeof MutationObserver==='function')new MutationObserver(()=>{paintAdminMenu();if(sidebar.classList.contains('open'))void refresh().catch(()=>{});}).observe(sidebar,{attributes:true,attributeFilter:['class']});
window.addEventListener('focus',()=>{void refresh().catch(()=>{});});
const api:AuthPublicApi=Object.freeze({ready:refresh().catch(()=>state),login:openLogin,ensureAuthenticated:ensureAuth,state:()=>Object.freeze({required:state.required,authenticated:state.authenticated}),fetch:hafizeFetch});
(globalThis as typeof globalThis & {HafizeAuth?:AuthPublicApi}).HafizeAuth=api;
export { api as HafizeAuth };
