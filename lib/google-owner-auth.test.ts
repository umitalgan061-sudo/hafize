import {describe,it,expect,vi} from 'vitest';
import {createGoogleOwnerAuth} from './google-owner-auth.ts';
const env={HAFIZE_GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',HAFIZE_GOOGLE_CLIENT_SECRET:'test-client-secret',HAFIZE_GOOGLE_OWNER_EMAIL:'owner@gmail.com',HAFIZE_GOOGLE_ORIGIN:'https://hafize.example.com',HAFIZE_GOOGLE_ONLY:'true'};
const sessionSecret='a'.repeat(32);
function fixture(user:Record<string,unknown>={email:'owner@gmail.com',email_verified:true,sub:'12345'}){
 let clock=1000000;
 const fetchImpl=vi.fn(async(url:unknown,_init?:RequestInit)=>Response.json(String(url).endsWith('/token')?{access_token:'test-access',token_type:'Bearer'}:user));
 const auth=createGoogleOwnerAuth({env,sessionSecret,fetchImpl:fetchImpl as typeof fetch,now:()=>clock});
 const start=()=>{const f=auth.start(),u=new URL(f.url);return {f,u,input:{cookie:f.cookie,code:'one-time-code',state:u.searchParams.get('state')!}};};
 return {auth,start,fetchImpl,advance:()=>{clock+=601000;}};
}
describe('Google owner sign-in',()=>{
 it('requires exact verified Gmail, uses PKCE and a signed short-lived callback cookie',async()=>{
  const f=fixture(),{f:flow,u,input}=f.start();
  expect(f.auth.googleOnly).toBe(true);
  expect(u.origin).toBe('https://accounts.google.com');
  expect(u.searchParams.get('scope')).toBe('openid email');
  expect(u.searchParams.get('code_challenge_method')).toBe('S256');
  expect(u.searchParams.get('redirect_uri')).toBe('https://hafize.example.com/api/auth/google/callback');
  expect(flow.cookie).toContain('HttpOnly; Secure; SameSite=Lax');
  expect(await f.auth.complete(input)).toEqual({sub:"12345",email:"owner@gmail.com",owner:true});
  const request=f.fetchImpl.mock.calls[0]?.[1]?.body as URLSearchParams;
  expect(request.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
  expect(f.fetchImpl.mock.calls[1]?.[1]?.headers).toEqual({Authorization:'Bearer test-access'});
 });
 it('rejects wrong, unverified or unpinned accounts',async()=>{
  for(const user of [{email:'other@gmail.com',email_verified:true,sub:'12345'},{email:'owner@gmail.com',email_verified:false,sub:'12345'}]){
   const f=fixture(user);await expect(f.auth.complete(f.start().input)).rejects.toThrow('GOOGLE_ACCOUNT_DENIED');
  }
  const f=fixture(),auth=createGoogleOwnerAuth({env:{...env,HAFIZE_GOOGLE_OWNER_SUB:'999'},sessionSecret,fetchImpl:f.fetchImpl as typeof fetch});
  const flow=auth.start();await expect(auth.complete({cookie:flow.cookie,state:new URL(flow.url).searchParams.get('state')!,code:'code'})).rejects.toThrow('GOOGLE_ACCOUNT_DENIED');
 });
 it('rejects state tampering, missing cookie, and expired callbacks before contacting Google',async()=>{
  const f=fixture(),{input}=f.start();
  await expect(f.auth.complete({...input,state:'wrong'})).rejects.toThrow('GOOGLE_STATE_INVALID');
  await expect(f.auth.complete({...input,cookie:''})).rejects.toThrow('GOOGLE_STATE_INVALID');
  f.advance();await expect(f.auth.complete(input)).rejects.toThrow('GOOGLE_STATE_INVALID');
  expect(f.fetchImpl).not.toHaveBeenCalled();
 });
 it('does not disable the legacy key if the Google configuration is incomplete',()=>{
  for(const incomplete of [{...env,HAFIZE_GOOGLE_CLIENT_SECRET:''},{...env,HAFIZE_GOOGLE_ORIGIN:'http://hafize.example.com'},{...env,HAFIZE_GOOGLE_OWNER_EMAIL:'other@example.com'}]){
   const auth=createGoogleOwnerAuth({env:incomplete,sessionSecret});expect(auth.configured).toBe(false);expect(auth.googleOnly).toBe(false);
   expect(()=>auth.start()).toThrow('GOOGLE_NOT_CONFIGURED');
  }
 });
});
it('issues a separate member identity for verified Gmail when member access is enabled',async()=>{
  const f=fixture({email:'member@gmail.com',email_verified:true,sub:'222'});
  const auth=createGoogleOwnerAuth({env:{...env,HAFIZE_GMAIL_MEMBERS:'true'},sessionSecret,fetchImpl:f.fetchImpl as typeof fetch});
  const flow=auth.start();
  expect(await auth.complete({cookie:flow.cookie,state:new URL(flow.url).searchParams.get('state')!,code:'x'})).toEqual({sub:'222',email:'member@gmail.com',owner:false});
  expect(auth.isOwner('222','member@gmail.com')).toBe(false);
});
