import {describe,it,expect,vi} from 'vitest';
import {generateKeyPairSync,createVerify} from 'node:crypto';
import {createFirebasePreviewCredential} from './firebase-preview-credential.ts';
describe('dedicated Firebase preview credentials',()=>{
 it('fails closed on missing or invalid config',()=>{
  expect(createFirebasePreviewCredential(undefined)).toBeNull();
  expect(createFirebasePreviewCredential('{"type":"service_account"}')).toBeNull();
 });
 it('signs a scoped assertion, pins OAuth endpoint and caches short-lived credentials',async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const raw=JSON.stringify({type:'service_account',client_email:'preview@demo-project.iam.gserviceaccount.com',private_key:privateKey.export({type:'pkcs8',format:'pem'}),token_uri:'https://example.com/not-trusted'});
  const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
   expect(String(url)).toBe('https://oauth2.googleapis.com/token');
   expect(init?.redirect).toBe('error');
   const body=init?.body as URLSearchParams;
   const [header,payload,signature]=body.get('assertion')!.split('.');
   expect(createVerify('RSA-SHA256').update(header+'.'+payload).verify(publicKey,Buffer.from(signature!,'base64url'))).toBe(true);
   expect(JSON.parse(Buffer.from(payload!,'base64url').toString())).toMatchObject({scope:'https://www.googleapis.com/auth/firebase.hosting',aud:'https://oauth2.googleapis.com/token'});
   return Response.json({access_token:'mock-access-value',expires_in:3600,token_type:'Bearer'});
  });
  const get=createFirebasePreviewCredential(raw,fetchImpl)!;
  expect(await Promise.all([get(),get()])).toEqual(['mock-access-value','mock-access-value']);
  expect(await get()).toBe('mock-access-value');
  expect(fetchImpl).toHaveBeenCalledTimes(1);
 });
});
