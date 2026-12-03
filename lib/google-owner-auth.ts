import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
const COOKIE='hafize_google_flow';
const TTL=600;
type Env=Record<string,string|undefined>;
type Flow={state:string;verifier:string;exp:number};
const error=(code:string):never=>{throw new Error(code);};
function equal(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
export function createGoogleOwnerAuth({env,sessionSecret,fetchImpl=globalThis.fetch,now=()=>Date.now()}:{env:Env;sessionSecret:string;fetchImpl?:typeof fetch;now?:()=>number}){
 const clientId=env.HAFIZE_GOOGLE_CLIENT_ID?.trim()||'';
 const clientSecret=env.HAFIZE_GOOGLE_CLIENT_SECRET?.trim()||'';
 const email=env.HAFIZE_GOOGLE_OWNER_EMAIL?.trim().toLowerCase()||'';
 const ownerSub=env.HAFIZE_GOOGLE_OWNER_SUB?.trim()||'';
 let origin='';
 try{const u=new URL(env.HAFIZE_GOOGLE_ORIGIN||'');if(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==='/')origin=u.origin;}catch{}
 const configured=Boolean(sessionSecret.length>=32&&/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)&&clientSecret.length>=8&&clientSecret.length<=1024&&/^[a-z0-9.]+@gmail\.com$/.test(email)&&origin&&(!ownerSub||/^[0-9]{1,64}$/.test(ownerSub)));
 const members=env.HAFIZE_GMAIL_MEMBERS==='true';
 const googleOnly=configured&&(members||/^(true|1)$/i.test(env.HAFIZE_GOOGLE_ONLY||''));
 const redirectUri=origin+'/api/auth/google/callback';
 const mac=(v:string)=>createHmac('sha256',sessionSecret).update('hafize-google-flow-v1:'+v).digest('base64url');
 function flowCookie(value:string,maxAge:number){return COOKIE+'='+value+'; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age='+maxAge;}
 function start(){
  if(!configured)return error('GOOGLE_NOT_CONFIGURED');
  const flow:Flow={state:randomBytes(32).toString('base64url'),verifier:randomBytes(48).toString('base64url'),exp:Math.floor(now()/1000)+TTL};
  const payload=Buffer.from(JSON.stringify(flow)).toString('base64url');
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:'openid email',state:flow.state,code_challenge:createHash('sha256').update(flow.verifier).digest('base64url'),code_challenge_method:'S256',access_type:'online',prompt:'select_account'}).toString();
  return {url:url.href,cookie:flowCookie(payload+'.'+mac(payload),TTL)};
 }
 function readFlow(cookie:string,state:string){
  const raw=cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
  if(raw.length>2048||state.length>128)return error('GOOGLE_STATE_INVALID');
  const [payload,sig,...extra]=raw.split('.');
  if(!payload||!sig||extra.length||!equal(mac(payload),sig))return error('GOOGLE_STATE_INVALID');
  let flow:Flow;try{flow=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));}catch{return error('GOOGLE_STATE_INVALID');}
  if(!flow||typeof flow.state!=='string'||!equal(flow.state,state)||!Number.isInteger(flow.exp)||flow.exp<=Math.floor(now()/1000)||flow.exp>Math.floor(now()/1000)+TTL||typeof flow.verifier!=='string'||!/^[A-Za-z0-9_-]{43,128}$/.test(flow.verifier))return error('GOOGLE_STATE_INVALID');
  return flow;
 }
 async function googleJson(url:string,init:RequestInit){
  try{const r=await fetchImpl(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)return error('GOOGLE_PROVIDER_FAILED');const result=await r.json();if(!result||typeof result!=='object'||Array.isArray(result))return error('GOOGLE_PROVIDER_FAILED');return result as Record<string,unknown>;}catch{return error('GOOGLE_PROVIDER_FAILED');}
 }
 async function complete({cookie,code,state}:{cookie:string;code:string;state:string}){
  if(!configured)return error('GOOGLE_NOT_CONFIGURED');
  const flow=readFlow(cookie,state);
  if(!code||code.length>4096)return error('GOOGLE_CODE_INVALID');
  // Only accept the identity from Google's authenticated UserInfo endpoint,
  // after exchanging a state- and PKCE-bound one-time code on the server.
  const token=await googleJson('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,redirect_uri:redirectUri,grant_type:'authorization_code',code_verifier:flow.verifier})});
  if(typeof token.access_token!=='string'||token.access_token.length>8192||!token.access_token||String(token.token_type).toLowerCase()!=='bearer')return error('GOOGLE_PROVIDER_FAILED');
  const user=await googleJson('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+token.access_token}});
  if(user.email_verified!==true||typeof user.email!=='string'||!/^([a-z0-9.]+)@gmail\.com$/i.test(user.email)||typeof user.sub!=='string'||!/^[0-9]{1,64}$/.test(user.sub))return error('GOOGLE_ACCOUNT_DENIED');
  const address=user.email.toLowerCase();
  const owner=address===email&&(!ownerSub||user.sub===ownerSub);
  if(!owner&&(!members||address===email))return error('GOOGLE_ACCOUNT_DENIED');
  return {sub:user.sub,email:address,owner};
 }
 return Object.freeze({configured,googleOnly,members,isOwner:(sub:string,address:string)=>address===email&&(!ownerSub||ownerSub===sub),start,complete,clearCookie:()=>flowCookie('',0)});
}
