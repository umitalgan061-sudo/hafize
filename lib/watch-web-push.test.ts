import {describe,it,expect} from 'vitest';
import {createPublicKey,verify} from 'node:crypto';
import {normalizePushEndpoint,createWatchPushSender} from './watch-web-push.ts';
const endpoint='https://fcm.googleapis.com/fcm/send/abcdefghijklmnop1234';
describe('bounded empty web push',()=>{
 it('rejects unsafe host/path, userinfo, fragments and queries',()=>{
   for(const raw of ['https://127.0.0.1/','https://fcm.googleapis.com.evil.test/fcm/send/abcdefghijklmnop1234',endpoint+'?secret=1',endpoint+'#frag','https://a:b@fcm.googleapis.com/fcm/send/abcdefghijklmnop1234','https://fcm.googleapis.com/admin'])expect(()=>normalizePushEndpoint(raw)).toThrow();
   expect(normalizePushEndpoint(endpoint)).toBe(endpoint);
 });
 it('signs stable ES256 VAPID authorization and sends no payload',async()=>{
   const key=Buffer.alloc(32,4);let captured:RequestInit|undefined;
   const sender=createWatchPushSender(key,async(_url,init)=>{captured=init;return new Response(null,{status:201});});
   expect(sender.publicKey).toBe(createWatchPushSender(key).publicKey);
   expect(await sender.send(endpoint)).toBe('accepted');expect(captured?.body).toBeUndefined();expect(captured?.redirect).toBe('error');
   const headers=new Headers(captured?.headers),token=headers.get('Authorization')!.match(/^vapid t=([^,]+), k=(.+)$/)!;
   const [h,p,s]=token[1]!.split('.');const point=Buffer.from(token[2]!,'base64url');
   const publicKey=createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:point.subarray(1,33).toString('base64url'),y:point.subarray(33).toString('base64url')}});
   expect(verify('sha256',Buffer.from(h+'.'+p),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(s!,'base64url'))).toBe(true);
   expect(JSON.parse(Buffer.from(p!,'base64url').toString()).aud).toBe('https://fcm.googleapis.com');
 });
 it('classifies gone subscriptions and does not retry an ambiguous request',async()=>{
   expect(await createWatchPushSender(Buffer.alloc(32,4),async()=>new Response(null,{status:410})).send(endpoint)).toBe('gone');
   let attempts=0;expect(await createWatchPushSender(Buffer.alloc(32,4),async()=>{attempts++;throw Error();}).send(endpoint)).toBe('uncertain');expect(attempts).toBe(1);
 });
});
