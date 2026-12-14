// Decides every browser step an agent proposes before the browser worker runs it.
// Page text is data: nothing here reads instructions from a page, and a page can never widen
// the host list, approve its own form or lift the emergency stop.
import net from 'node:net';

export type ElementRef={role:string;name:string;tag?:string;inputType?:string;autocomplete?:string;fieldName?:string};
export type BrowserAction=
  |{kind:'navigate';url:string}
  |{kind:'click';target:ElementRef}
  |{kind:'scroll';dy:number}
  |{kind:'type';target:ElementRef;text:string}
  |{kind:'select';target:ElementRef;value:string}
  |{kind:'submit';target:ElementRef}
  |{kind:'upload';target:ElementRef}
  |{kind:'download';url:string}
  |{kind:'switchTab';index:number};
export type Decision={verdict:'allow'|'approve'|'deny';code:string};

const SENSITIVE_AUTOCOMPLETE=/^(?:current-password|new-password|one-time-code|cc-[a-z-]+|transaction-[a-z-]+)$/i;
const SENSITIVE_NAME=/(?:parola|şifre|password|passcode|pin\b|kart\s*(?:no|numara)|card\s*number|cvv|cvc|güvenlik kodu|son kullanma|iban|hesap no|tc\s*kimlik|kimlik no|ssn|social security|doğrulama kodu|verification code|tek kullanımlık)/iu;
const CONSEQUENTIAL=/(?:gönder|satın al|sipariş|öde|ödeme|sil|kaldır|onayla|yayınla|yayımla|paylaş|kaydol|üye ol|hesap oluştur|abone ol|kabul ediyorum|imzala|başvur|submit|send|buy|purchase|order|pay|checkout|delete|remove|confirm|publish|share|sign up|register|subscribe|accept|agree|apply)/iu;
const CHALLENGE=/(?:captcha|robot değilim|i'?m not a robot|human verification|insan olduğunu|güvenlik doğrulaması|verify you are human)/iu;

const clean=(value:unknown,max:number)=>typeof value==='string'?value.slice(0,max):'';
export function hostAllowed(host:string,allowed:readonly string[]){
  const h=host.toLowerCase();
  if(!h||net.isIP(h)||h==='localhost'||h.endsWith('.local')||h.endsWith('.internal'))return false;
  return allowed.some(root=>{const r=root.toLowerCase();return h===r||h.endsWith('.'+r);});
}
export function allowedUrl(value:string,allowed:readonly string[]):URL|null{
  if(typeof value!=='string'||value.length>2048||/[\u0000- \u007f\\]/.test(value))return null;
  try{const u=new URL(value);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&hostAllowed(u.hostname,allowed)?u:null;}catch{return null;}
}
export function sensitiveField(target:ElementRef){
  const type=clean(target.inputType,40).toLowerCase();
  return type==='password'||SENSITIVE_AUTOCOMPLETE.test(clean(target.autocomplete,60))||SENSITIVE_NAME.test(clean(target.name,300)+' '+clean(target.fieldName,120));
}

/**
 * One policy per browser session. The host list comes from the user's request, never from a
 * page. Consequential steps (submit, purchase, delete, upload, download, account creation)
 * return "approve": the caller must get the user's explicit yes for that exact step.
 */
export function createBrowserAgentPolicy({allowedHosts,maxPerMinute=30,maxPerSession=200,now=Date.now}:{allowedHosts:readonly string[];maxPerMinute?:number;maxPerSession?:number;now?:()=>number}){
  const hosts=Object.freeze(allowedHosts.map(h=>h.toLowerCase().trim()).filter(h=>/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(h)&&!net.isIP(h)));
  let stopped=false,total=0;const recent:number[]=[];
  function budget():Decision|null{
    const at=now();while(recent.length&&at-recent[0]!>=60_000)recent.shift();
    if(total>=maxPerSession||recent.length>=maxPerMinute)return {verdict:'deny',code:'BROWSER_ACTION_BUDGET'};
    return null;
  }
  function classify(action:BrowserAction):Decision{
    switch(action?.kind){
      case 'navigate':return allowedUrl(action.url,hosts)?{verdict:'allow',code:'OK'}:{verdict:'deny',code:'BROWSER_HOST_NOT_ALLOWED'};
      case 'download':return allowedUrl(action.url,hosts)?{verdict:'approve',code:'BROWSER_DOWNLOAD_NEEDS_APPROVAL'}:{verdict:'deny',code:'BROWSER_HOST_NOT_ALLOWED'};
      case 'scroll':return Number.isFinite(action.dy)&&Math.abs(action.dy)<=5000?{verdict:'allow',code:'OK'}:{verdict:'deny',code:'BROWSER_INPUT_INVALID'};
      case 'switchTab':return Number.isSafeInteger(action.index)&&action.index>=0&&action.index<8?{verdict:'allow',code:'OK'}:{verdict:'deny',code:'BROWSER_INPUT_INVALID'};
      case 'type':case 'select':{
        if(!action.target||sensitiveField(action.target))return {verdict:'deny',code:'BROWSER_SENSITIVE_FIELD'};
        const text=action.kind==='type'?action.text:action.value;
        if(typeof text!=='string'||!text.length||text.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text))return {verdict:'deny',code:'BROWSER_INPUT_INVALID'};
        return {verdict:'allow',code:'OK'};
      }
      case 'click':{
        if(!action.target)return {verdict:'deny',code:'BROWSER_INPUT_INVALID'};
        const label=clean(action.target.name,300);
        if(CHALLENGE.test(label))return {verdict:'deny',code:'BROWSER_CHALLENGE_NOT_BYPASSED'};
        if(clean(action.target.inputType,40).toLowerCase()==='submit'||CONSEQUENTIAL.test(label))return {verdict:'approve',code:'BROWSER_ACTION_NEEDS_APPROVAL'};
        if(clean(action.target.inputType,40).toLowerCase()==='file')return {verdict:'approve',code:'BROWSER_UPLOAD_NEEDS_APPROVAL'};
        return {verdict:'allow',code:'OK'};
      }
      case 'submit':return {verdict:'approve',code:'BROWSER_ACTION_NEEDS_APPROVAL'};
      case 'upload':return {verdict:'approve',code:'BROWSER_UPLOAD_NEEDS_APPROVAL'};
      default:return {verdict:'deny',code:'BROWSER_INPUT_INVALID'};
    }
  }
  /** Checks one step. An allowed or approved step counts against the budget only when run. */
  function decide(action:BrowserAction):Decision{
    if(stopped)return {verdict:'deny',code:'BROWSER_EMERGENCY_STOPPED'};
    return budget()??classify(action);
  }
  function record(){total++;recent.push(now());}
  return Object.freeze({decide,record,stop(){stopped=true;},get stopped(){return stopped;},hosts});
}

const SECRET_HEADER=/^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token|x-csrf-token|x-xsrf-token|x-amz-security-token)$/i;
const SECRET_PARAM=/(?:token|key|secret|sig|signature|session|code|auth|password|passwd|credential)/i;
export type NetworkEntry={method:string;url:string;status:number;type:string;requestHeaders?:Record<string,string>;responseHeaders?:Record<string,string>};
/** Network Inspector view: no cookies, tokens, keys or bodies ever leave the browser worker. */
export function redactNetworkEntry(entry:NetworkEntry){
  const headers=(raw?:Record<string,string>)=>Object.fromEntries(Object.entries(raw??{}).slice(0,60).map(([k,v])=>[k.toLowerCase(),SECRET_HEADER.test(k)?'[gizlendi]':String(v).slice(0,300)]));
  let url='';
  try{const u=new URL(entry.url);u.username='';u.password='';u.hash='';for(const name of [...u.searchParams.keys()])if(SECRET_PARAM.test(name))u.searchParams.set(name,'[gizlendi]');url=u.href.slice(0,2048);}catch{url='[geçersiz adres]';}
  return {method:clean(entry.method,10).toUpperCase(),url,status:Number.isSafeInteger(entry.status)?entry.status:0,type:clean(entry.type,40),requestHeaders:headers(entry.requestHeaders),responseHeaders:headers(entry.responseHeaders)};
}
