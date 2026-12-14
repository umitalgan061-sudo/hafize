import {createECDH,createPrivateKey,hkdfSync,sign} from 'node:crypto';
// Empty Web Push messages (RFC 8030/8292). No task, identity, or result is sent to the push provider.
// Restrict outbound capability URLs to known browser push services. Never follow redirects.
export function normalizePushEndpoint(raw:unknown):string{
  if(typeof raw!=='string'||raw.length>1800)throw Error('PUSH_ENDPOINT_INVALID');
  let u:URL;try{u=new URL(raw);}catch{throw Error('PUSH_ENDPOINT_INVALID');}
  const host=u.hostname;
  const allowed=(host==='fcm.googleapis.com'&&/^\/fcm\/send\/[A-Za-z0-9:_-]{16,1600}$/u.test(u.pathname))||
    (host==='updates.push.services.mozilla.com'&&/^\/wpush\/v[12]\/[A-Za-z0-9_-]{16,1600}$/u.test(u.pathname))||
    ((host==='web.push.apple.com'||/^[a-z0-9-]+\.push\.apple\.com$/u.test(host))&&/^\/[A-Za-z0-9/_-]{16,1600}$/u.test(u.pathname));
  if(!allowed||u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)throw Error('PUSH_ENDPOINT_INVALID');
  return u.href;
}
export function createWatchPushSender(key:Buffer,fetchImpl:typeof fetch=globalThis.fetch,now=Date.now){
  if(key.length<32)throw Error('PUSH_KEY_INVALID');
  const ecdh=createECDH('prime256v1');
  // A stable, domain-separated key. Key rotation invalidates old browser subscriptions.
  let scalar:Buffer|undefined;
  for(let i=0;i<8;i++){
    const candidate=Buffer.from(hkdfSync('sha256',key,Buffer.alloc(0),'hafize-watch-vapid-v1:'+i,32));
    try{ecdh.setPrivateKey(candidate);scalar=candidate;break;}catch{}
  }
  if(!scalar)throw Error('PUSH_KEY_INVALID');
  const point=ecdh.getPublicKey();
  const publicKey=point.toString('base64url');
  const privateKey=createPrivateKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:point.subarray(1,33).toString('base64url'),y:point.subarray(33).toString('base64url'),d:scalar.toString('base64url')}});
  scalar.fill(0);
  const b64=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');
  async function send(endpoint:string,signal?:AbortSignal):Promise<'accepted'|'gone'|'rejected'|'uncertain'>{
    const url=new URL(normalizePushEndpoint(endpoint));
    const unsigned=b64({typ:'JWT',alg:'ES256'})+'.'+b64({aud:url.origin,exp:Math.floor(now()/1000)+3600,sub:'https://hafize-free.onrender.com/'});
    const jwt=unsigned+'.'+sign('sha256',Buffer.from(unsigned),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
    try{
      const response=await fetchImpl(url,{method:'POST',redirect:'error',cache:'no-store',headers:{Authorization:'vapid t='+jwt+', k='+publicKey,TTL:'3600',Urgency:'normal','Content-Length':'0',Topic:'hafize-watch'},signal:signal?AbortSignal.any([signal,AbortSignal.timeout(7000)]):AbortSignal.timeout(7000)});
      await response.body?.cancel().catch(()=>{});
      if(response.status===404||response.status===410)return 'gone';
      if(response.status===201||response.status===202)return 'accepted';
      return 'rejected';
    }catch{return 'uncertain';}
  }
  return{publicKey,send};
}
export type WatchPushSender=ReturnType<typeof createWatchPushSender>;
