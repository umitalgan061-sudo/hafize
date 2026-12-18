import {validRemoteFrame,type RemoteRequest,type RemoteAction} from './remote-browser-viewport.ts';
export const SHARED_FIXTURE='hafize-test:sehir-arama';
export const SHARED_BLANK='hafize:yeni-sekme';
/** A public https address the shared tab may show (the companion re-checks every connection). */
export function sharedWebUrl(value:unknown):value is string{
 if(typeof value!=='string'||value.length>2048||/[\u0000-\u0020\u007f\\]/.test(value))return false;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(u.hostname)&&!/(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|home\.arpa|localdomain)$/.test(u.hostname);}catch{return false;}
}
export const LOCAL_BROWSER_ENDPOINT='http://127.0.0.1:18787/v1/local';
const MAX_BODY=2100000;
const LOCAL_CODES=new Set(['LOCAL_PAIRING_REQUIRED','LOCAL_CHROMIUM_MISSING','LOCAL_RATE_LIMIT','BROWSER_BUSY','BROWSER_STARTING','BROWSER_OCCUPIED','BROWSER_RECOVERING','BROWSER_OPERATION_TIMEOUT','BROWSER_COMMAND_TIMEOUT','BROWSER_MEMORY_PRESSURE','BROWSER_SESSION_EXPIRED','BROWSER_TARGET_NOT_ALLOWED','BROWSER_TARGET_CHANGED','BROWSER_INPUT_INVALID','BROWSER_REQUEST_INVALID','BROWSER_TEXT_FIELD_REQUIRED','BROWSER_NAVIGATION_FAILED','BROWSER_NETWORK_BLOCKED','BROWSER_NETWORK_TUNNEL_FAILED','BROWSER_NETWORK_CERTIFICATE','BROWSER_NETWORK_DNS','BROWSER_FRAME_INVALID','BROWSER_WORKER_FAILED','BROWSER_CONTROL_CHANGED','BROWSER_STALE_DOCUMENT','BROWSER_SESSION_EXPIRED','BROWSER_COMMAND_EXPIRED','BROWSER_ACTION_OUTCOME_UNKNOWN','BROWSER_APPROVAL_REQUIRED','BROWSER_APPROVAL_PENDING','BROWSER_APPROVAL_EXPIRED','BROWSER_PRIVATE_INPUT_REQUIRED','BROWSER_TARGET_MISSING','BROWSER_AGENT_UNAVAILABLE','BROWSER_HISTORY_EMPTY','BROWSER_TAB_LIMIT','BROWSER_TAB_MISSING','BROWSER_TAB_LAST']);
export type SharedElement={ref:string;role:string;name:string;disabled:boolean;value?:string;options?:string[];checked?:boolean;submits?:boolean;sensitive?:boolean};
export type SharedApproval={id:string;until:number;granted:boolean;target:{role:string;name:string;fields:{name:string;value?:string}[]}};
export type SharedControl={controller:'agent'|'user';generation:number;approval:SharedApproval|null};
export type SharedTab={title:string;url:string;active:boolean};
/** What became of a window the page opened itself in this step: shown as a new tab, not opened (tab limit) or not opened (address refused or failed). */
export type SharedPopup='opened'|'limit'|'refused';
export type SharedFrame=SharedControl&{id:string;url:string;seq:number;image:string;tabs?:SharedTab[];popup?:SharedPopup};
export const MAX_SHARED_TABS=3;
export type SharedView=SharedFrame&{status:'observed'|'field_changed'|'clicked'|'submitted'|'approval_required'|'navigated'|'scrolled'|'tab_opened'|'tab_switched'|'tab_closed';changed:boolean;revision:string;title:string;headings:string[];elements:SharedElement[];sensitive:boolean;text?:string;scroll?:{y:number;max:number};tables?:PageTable[];offers?:PageOffer[]};
export type PageTable={caption:string;headers:string[];rows:string[][]};
export type PageOffer={name:string;price:string;currency:string;availability:'in_stock'|'limited'|'preorder'|'out_of_stock'|'unknown'};
const UUID=/^[a-f0-9-]{36}$/;
export function validControl(v:unknown):v is SharedControl{
 const c=v as SharedControl;
 if(!c||typeof c!=='object'||(c.controller!=='agent'&&c.controller!=='user')||!Number.isSafeInteger(c.generation)||c.generation<1)return false;
 const a=c.approval;
 return a===null||Boolean(a&&typeof a==='object'&&typeof a.id==='string'&&UUID.test(a.id)&&Number.isFinite(a.until)&&typeof a.granted==='boolean'&&a.target&&typeof a.target.name==='string'&&Array.isArray(a.target.fields)&&a.target.fields.length<=8);
}
/** A frame of the shared tab (offline test page, empty tab or public https page): same picture checks as a remote frame, plus control state. */
// A fixture-only helper never reports another address; a general-web helper may report any public https page.
function validTabs(t:unknown,web:boolean,url:unknown){
 if(t===undefined)return true;
 if(!web||!Array.isArray(t)||!t.length||t.length>MAX_SHARED_TABS)return false;
 const active=t.filter(x=>x&&x.active===true);
 return active.length===1&&active[0].url===url&&t.every(x=>x&&typeof x==='object'&&typeof x.title==='string'&&x.title.length<=80&&typeof x.active==='boolean'&&(x.url===SHARED_BLANK||sharedWebUrl(x.url)));
}
export function validSharedFrame(v:unknown,web=false):v is SharedFrame{
 const f=v as SharedFrame&{mode?:unknown;width?:unknown;height?:unknown};
 return validTabs(f?.tabs,web,f?.url)&&(f?.popup===undefined||web&&['opened','limit','refused'].includes(f.popup))&&Boolean(f&&typeof f==='object'&&f.mode==='remote-interactive'&&(f.url===SHARED_FIXTURE||web&&(f.url===SHARED_BLANK||sharedWebUrl(f.url)))&&typeof f.id==='string'&&UUID.test(f.id)&&f.width===1100&&f.height===800&&Number.isSafeInteger(f.seq)&&f.seq>0&&typeof f.image==='string'&&f.image.length<=2000000&&/^\/9j\/[A-Za-z0-9+/=]+$/.test(f.image)&&validControl(f));
}
const short=(v:unknown,n:number)=>typeof v==='string'&&v.length<=n;
const shortList=(v:unknown,max:number,n:number)=>Array.isArray(v)&&v.length<=max&&v.every(x=>short(x,n));
export function validPageFacts(r:{tables?:unknown;offers?:unknown},web:boolean){
 if(r.tables===undefined&&r.offers===undefined)return true;
 if(!web||!Array.isArray(r.tables)||r.tables.length>2||!Array.isArray(r.offers)||r.offers.length>6)return false;
 return r.tables.every(t=>t&&typeof t==='object'&&short(t.caption,80)&&shortList(t.headers,6,40)&&Array.isArray(t.rows)&&t.rows.length&&t.rows.length<=8&&t.rows.every((row:unknown)=>shortList(row,6,40)))&&
  r.offers.every(o=>o&&typeof o==='object'&&short(o.name,120)&&typeof o.price==='string'&&/^\d[\d.,]{0,15}$/.test(o.price)&&typeof o.currency==='string'&&/^(?:[A-Z]{3})?$/.test(o.currency)&&['in_stock','limited','preorder','out_of_stock','unknown'].includes(o.availability));
}
export function validView(v:unknown,web:boolean):v is SharedView{
 const r=v as SharedView;
 return validSharedFrame(v,web)&&['observed','field_changed','clicked','submitted','approval_required','navigated','scrolled','tab_opened','tab_switched','tab_closed'].includes(r.status)&&(r.text===undefined||typeof r.text==='string'&&r.text.length<=1500)&&validPageFacts(r,web)&&typeof r.revision==='string'&&/^[a-f0-9]{24}$/.test(r.revision)&&
  Array.isArray(r.headings)&&r.headings.every(h=>typeof h==='string')&&Array.isArray(r.elements)&&r.elements.length<=60&&
  r.elements.every((e,i)=>e&&e.ref==='e'+i&&typeof e.role==='string'&&typeof e.name==='string'&&(e.value===undefined||typeof e.value==='string'));
}
function fail(code:string){return Object.assign(new Error(code),{code});}
export function normalizeLocalPairingCode(raw:string):string|null{
 const value=raw.trim().toLowerCase();
 return /^[a-f0-9]{64}$/.test(value)?value:null;
}
export function createLocalBrowserClient(raw:string,{fetcher=fetch,scope=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')}:{fetcher?:typeof fetch;scope?:string}={}){
 const pairing=normalizeLocalPairingCode(raw);
 if(!pairing||!/^[a-f0-9]{64}$/.test(scope))throw fail('LOCAL_PAIRING_INVALID');
 let disposed=false,enabled=false,web=false,maxTabs=1,source:string|null=null;
 async function exchange(body:Record<string,unknown>,signal:AbortSignal,timeout:number){
  if(disposed)throw fail('LOCAL_PAIRING_REQUIRED');
  if(!(enabled&&(body.op==='agent'||body.op==='control'||web&&(body.op==='navigate'||body.op==='history'||body.op==='tab'&&maxTabs>1)))&&!['probe','open','frame','input','close'].includes(String(body.op)))throw fail('BROWSER_REQUEST_INVALID');
  if(body.op==='navigate'&&!sharedWebUrl(body.url)||body.op==='history'&&!['back','forward','reload'].includes(String(body.direction))||body.op==='tab'&&(body.action==='open'?!sharedWebUrl(body.url):!(['switch','close'].includes(String(body.action))&&Number.isSafeInteger(body.index)&&Number(body.index)>=0&&Number(body.index)<maxTabs)))throw fail('BROWSER_REQUEST_INVALID');
  let response:Response;
  try{
   response=await fetcher(LOCAL_BROWSER_ENDPOINT,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json','Authorization':'Bearer '+pairing,'X-Browser-Scope':scope},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)])});
  }catch{throw fail('LOCAL_BROWSER_UNREACHABLE');}
  if(Number(response.headers.get('content-length'))>MAX_BODY){await response.body?.cancel();throw fail('BROWSER_FRAME_INVALID');}
  const reader=response.body?.getReader();if(!reader)throw fail('BROWSER_FRAME_INVALID');
  const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;if(value){size+=value.byteLength;if(size>MAX_BODY){await reader.cancel();throw fail('BROWSER_FRAME_INVALID');}chunks.push(value);}}}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  let result:Record<string,unknown>;
  try{result=JSON.parse(new TextDecoder().decode(bytes));if(!result||typeof result!=='object'||Array.isArray(result))throw Error('invalid');}catch{throw fail('BROWSER_FRAME_INVALID');}
  if(!response.ok){const code=String(result.error||'');throw fail(LOCAL_CODES.has(code)?code:'BROWSER_WORKER_FAILED');}
  if(body.op==='probe'){if(result.ok!==true||result.protocol!==1||result.mode!=='local-companion')throw fail('LOCAL_CHROMIUM_MISSING');enabled=result.sharedTab===1||result.sharedTab===2;web=result.sharedTab===2&&result.generalWeb===true;maxTabs=web&&Number.isSafeInteger(result.multiTab)?Math.min(MAX_SHARED_TABS,Math.max(1,Number(result.multiTab))):1;source=typeof result.source==='string'&&/^sha256:[a-f0-9]{16}$/.test(result.source)?result.source:null;return true;}
  if(body.op==='control'){if(!validControl(result))throw fail('BROWSER_FRAME_INVALID');return result;}
  if(body.op==='agent'){if(!validView(result,web)||result.id!==body.id)throw fail('BROWSER_FRAME_INVALID');return result;}
  if(body.op==='close'){if(result.closed!==true)throw fail('BROWSER_WORKER_FAILED');return {closed:true};}
  const shared=enabled&&(body.url===SHARED_FIXTURE||body.url===SHARED_BLANK||Object.hasOwn(result,'controller'));
  if(shared?!validSharedFrame(result,web):!validRemoteFrame(result))throw fail('BROWSER_FRAME_INVALID');
  if(body.op!=='open'&&result.id!==body.id)throw fail('BROWSER_FRAME_INVALID');
  return result;
 }
 const request:RemoteRequest=(body,signal)=>exchange(body,signal,50000);
 // The shared tab: one live page that the owner and Hafize take turns on.
 const shared=Object.freeze({
  open:(signal:AbortSignal,blank=false)=>exchange({op:'open',url:blank&&web?SHARED_BLANK:SHARED_FIXTURE},signal,50000) as Promise<SharedFrame>,
  navigate:(id:string,url:string,signal:AbortSignal)=>exchange({op:'navigate',id,url},signal,30000) as Promise<SharedFrame>,
  history:(id:string,direction:'back'|'forward'|'reload',signal:AbortSignal)=>exchange({op:'history',id,direction},signal,30000) as Promise<SharedFrame>,
  tab:(id:string,change:{action:'open';url:string}|{action:'switch'|'close';index:number},signal:AbortSignal)=>exchange({op:'tab',id,...change},signal,30000) as Promise<SharedFrame>,
  frame:(id:string,signal:AbortSignal)=>exchange({op:'frame',id,active:true},signal,20000) as Promise<SharedFrame>,
  input:(id:string,action:RemoteAction,signal:AbortSignal)=>exchange({op:'input',id,action},signal,20000) as Promise<SharedFrame>,
  control:(id:string,kind:'take'|'return'|'approve'|'deny',signal:AbortSignal,approval?:string)=>exchange({op:'control',id,kind,...(approval?{approval}:{})},signal,6000) as Promise<SharedControl>,
  agent:(id:string,seen:{generation:number;revision:string|null},action:Record<string,unknown>,signal:AbortSignal)=>
   exchange({op:'agent',id,generation:seen.generation,revision:seen.revision,actionId:crypto.randomUUID(),expires:Date.now()+12000,action},signal,14000) as Promise<SharedView>,
  close:(id:string)=>exchange({op:'close',id},AbortSignal.timeout(8000),8000),
 });
 return Object.freeze({source:()=>source,shared,canExercise:()=>enabled&&!disposed,canBrowseWeb:()=>web&&!disposed,maxTabs:()=>disposed?1:maxTabs,probe:(signal:AbortSignal)=>exchange({op:'probe'},signal,6000),request,dispose(){disposed=true;}});
}
export type LocalBrowserClient=ReturnType<typeof createLocalBrowserClient>;
/** What the live tab needs from an engine: the paired companion or the owner's cloud worker. */
export type LiveTabClient=Pick<LocalBrowserClient,'shared'|'canExercise'|'canBrowseWeb'|'maxTabs'>&{engine?:'local'|'cloud'};
