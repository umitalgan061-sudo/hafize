import {createPrivateKey,createSign} from 'node:crypto';
import {StaticDeliveryError} from './firebase-static-preview.ts';
const TOKEN_ENDPOINT='https://oauth2.googleapis.com/token';
const SCOPE='https://www.googleapis.com/auth/firebase.hosting';
export function createFirebasePreviewCredential(raw:unknown,fetchImpl:typeof fetch=fetch,clock=Date.now){
 if(typeof raw!=='string'||!raw.trim()||raw.length>20000)return null;
 try{
  const data=JSON.parse(raw);
  if(data.type!=='service_account'||typeof data.client_email!=='string'||!/^[a-z0-9_.-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(data.client_email)||typeof data.private_key!=='string')return null;
  const key=createPrivateKey(data.private_key);
  if(key.asymmetricKeyType!=='rsa')return null;
  const email=data.client_email;
  let cached:{value:string;expiry:number}|null=null;
  let pending:Promise<string>|null=null;
  const acquire=async()=>{
   const now=Math.floor(clock()/1000);
   if(cached&&cached.expiry>now+120)return cached.value;
   if(pending)return pending;
   pending=(async()=>{
    try{
     const enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url');
     const unsigned=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:email,scope:SCOPE,aud:TOKEN_ENDPOINT,iat:now,exp:now+600});
     const assertion=unsigned+'.'+createSign('RSA-SHA256').update(unsigned).sign(key).toString('base64url');
     const r=await fetchImpl(TOKEN_ENDPOINT,{method:'POST',redirect:'error',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(15000)});
     if(!r.ok){await r.body?.cancel().catch(()=>{});throw new StaticDeliveryError('SITE_PREVIEW_AUTH_FAILED',503);}
     const result=await r.json() as {access_token?:unknown;expires_in?:unknown;token_type?:unknown};
     if(typeof result.access_token!=='string'||result.access_token.length<10||result.access_token.length>8192||/[\s]/.test(result.access_token)||typeof result.expires_in!=='number'||!Number.isFinite(result.expires_in)||result.expires_in<60||String(result.token_type).toLowerCase()!=='bearer')throw new StaticDeliveryError('SITE_PREVIEW_AUTH_FAILED',503);
     cached={value:result.access_token,expiry:now+Math.min(3600,result.expires_in)};
     return cached.value;
    }catch{throw new StaticDeliveryError('SITE_PREVIEW_AUTH_FAILED',503);}
   })();
   try{return await pending;}finally{pending=null;}
  };
  return acquire;
 }catch{return null;}
}
