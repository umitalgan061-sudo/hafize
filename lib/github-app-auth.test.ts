import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPrivateKey, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGitHubAppAuth, GitHubAppAuthError } from './github-app-auth.ts';

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const dir of temporaryDirectories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'hafize-app-test-'));
  temporaryDirectories.push(directory);
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const path = join(directory, 'app.pem');
  writeFileSync(path, privateKey.export({ type: 'pkcs8', format: 'pem' }));
  return { path, publicKey };
}

function tokenResponse(token: string, expiresAt: string, status = 201): Response {
  return new Response(JSON.stringify({ token, expires_at: expiresAt }), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

describe('GitHub App authentication', () => {
  it('signs a short-lived RS256 JWT and caches the installation token', async () => {
    const { path, publicKey } = fixture();
    let calls = 0;
    const now = Date.parse('2026-11-19T12:00:00Z');
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      expect(String(input)).toBe('https://api.github.com/app/installations/183684460/access_tokens');
      expect(init?.method).toBe('POST');
      const headers = new Headers(init?.headers);
      const jwt = String(headers.get('Authorization')).replace(/^Bearer /, '');
      const [head, body, signature] = jwt.split('.');
      expect(JSON.parse(Buffer.from(head, 'base64url').toString()).alg).toBe('RS256');
      expect(JSON.parse(Buffer.from(body, 'base64url').toString()).iss).toBe('5833389');
      expect(verify('RSA-SHA256', Buffer.from(head + '.' + body), publicKey,
        Buffer.from(signature, 'base64url'))).toBe(true);
      return tokenResponse('ghs_' + 'a'.repeat(40), new Date(now + 3_600_000).toISOString());
    });

    const auth = createGitHubAppAuth({
      appId: '5833389', installationId: '183684460',
      privateKeyPath: path, fetchImpl, now: () => now
    });
    const [first, second] = await Promise.all([auth.installationToken(), auth.installationToken()]);
    expect(first).toBe(second);
    expect(calls).toBe(1);
    expect(await auth.installationToken()).toBe(first);
    expect(calls).toBe(1);
  });

  it('replaces caller authorization with the installation token on repository requests', async () => {
    const { path } = fixture();
    const now = Date.parse('2026-11-19T12:00:00Z');
    const seen: Array<{ url: string; auth: string | null }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/access_tokens')) {
        return tokenResponse('ghs_' + 'b'.repeat(40), new Date(now + 3_600_000).toISOString());
      }
      seen.push({ url, auth: new Headers(init?.headers).get('Authorization') });
      return new Response('{}', { status: 200 });
    });
    const auth = createGitHubAppAuth({
      appId: '5833389', installationId: '183684460',
      privateKeyPath: path, fetchImpl, now: () => now
    });
    await auth.authenticatedFetch('https://api.github.com/repos/owner/repository', {
      headers: { Authorization: 'Bearer outdated-token' }
    });
    expect(seen).toEqual([{
      url: 'https://api.github.com/repos/owner/repository',
      auth: 'Bearer ghs_' + 'b'.repeat(40)
    }]);
  });

  it('blocks forwarding installation credentials to any other origin or endpoint', async () => {
    const { path } = fixture();
    const fetchImpl = vi.fn();
    const auth = createGitHubAppAuth({
      appId: '5833389', installationId: '183684460',
      privateKeyPath: path, fetchImpl
    });
    await expect(auth.authenticatedFetch('https://evil.example/repos/owner/repo'))
      .rejects.toMatchObject({ code: 'GITHUB_APP_ENDPOINT_BLOCKED', status: 403 });
    await expect(auth.authenticatedFetch('https://api.github.com/user'))
      .rejects.toMatchObject({ code: 'GITHUB_APP_ENDPOINT_BLOCKED', status: 403 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });


  it('discovers the verified bot account without transmitting an installation token', async () => {
    const { path } = fixture();
    const now = Date.parse('2026-11-19T12:00:00Z');
    const requests: Array<{ url: string; headers: Headers }> = [];
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(url), headers: new Headers(init?.headers) });
      return new Response(JSON.stringify({
        id: 123456789,
        login: 'hafize-umitalgan[bot]',
        type: 'Bot'
      }), { status: 200 });
    });

    const auth = createGitHubAppAuth({
      appId: '5833389', installationId: '183684460', appSlug: 'hafize-umitalgan',
      privateKeyPath: path, fetchImpl, now: () => now
    });

    const [first, second] = await Promise.all([auth.botCommitIdentity(), auth.botCommitIdentity()]);
    expect(first).toEqual({
      name: 'hafize-umitalgan[bot]',
      email: '123456789+hafize-umitalgan[bot]@users.noreply.github.com'
    });
    expect(second).toBe(first);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.github.com/users/hafize-umitalgan%5Bbot%5D');
    expect(requests[0]?.headers.has('Authorization')).toBe(false);
  });

  it('refuses suspicious bot identity replies', async () => {
    const { path } = fixture();
    const auth = createGitHubAppAuth({
      appId: '5833389', installationId: '183684460', appSlug: 'hafize-umitalgan',
      privateKeyPath: path,
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({
        id: 42, login: 'another-app[bot]', type: 'Bot'
      })))
    });
    await expect(auth.botCommitIdentity()).rejects.toMatchObject({
      code: 'GITHUB_APP_BOT_IDENTITY_INVALID', status: 502
    });
  });

  it('never permits transparent redirects on requests carrying app credentials', async () => {
    const { path } = fixture();
    const now = Date.parse('2026-11-19T12:00:00Z');
    const requests: RequestInit[] = [];
    const auth = createGitHubAppAuth({
      appId: '5833389', installationId: '183684460',
      privateKeyPath: path, now: () => now,
      fetchImpl: vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        requests.push(init ?? {});
        return String(url).includes('/access_tokens')
          ? tokenResponse('ghs_' + 'c'.repeat(40), new Date(now + 3_600_000).toISOString())
          : new Response('{}', { status: 200 });
      })
    });
    await auth.authenticatedFetch('https://api.github.com/repos/owner/repo', { redirect: 'follow' });
    expect(requests.at(-1)?.redirect).toBe('error');
    await auth.authenticatedFetch('https://api.github.com/repos/owner/repo/actions/jobs/42/logs',{method:'GET',redirect:'manual'});
    expect(requests.at(-1)?.redirect).toBe('manual');
    await auth.authenticatedFetch('https://api.github.com/repos/owner/repo/actions/jobs/42/logs',{method:'GET',redirect:'follow'});
    expect(requests.at(-1)?.redirect).toBe('error');
    await auth.authenticatedFetch('https://api.github.com/repos/owner/repo',{method:'GET',redirect:'manual'});
    expect(requests.at(-1)?.redirect).toBe('error');
  });

  it('fails closed on inaccessible or non-RSA private keys', () => {
    expect(() => createGitHubAppAuth({
      appId: '5833389', installationId: '183684460', privateKeyPath: 'missing.pem'
    })).toThrowError(new GitHubAppAuthError('GITHUB_APP_PRIVATE_KEY_INVALID'));
    const { path } = fixture();
    expect(() => createGitHubAppAuth({
      appId: 'abc', installationId: '183684460', privateKeyPath: path
    })).toThrowError(new GitHubAppAuthError('GITHUB_APP_INVALID_CONFIGURATION'));
  });

  it('rejects invalid token replies without exposing token payloads', async () => {
    const { path } = fixture();
    const fetchImpl = vi.fn(async () => new Response('not authorized', { status: 401 }));
    const auth = createGitHubAppAuth({
      appId: '5833389', installationId: '183684460',
      privateKeyPath: path, fetchImpl
    });
    await expect(auth.installationToken()).rejects.toMatchObject({
      code: 'GITHUB_APP_TOKEN_EXCHANGE_FAILED', status: 401
    });
  });
});

it.each([403,429])('recovers bot identity after anonymous HTTP %i',async(status)=>{
 const {path}=fixture();const now=Date.parse('2026-11-19T12:00:00Z');
 const calls:Array<{url:string;init?:RequestInit}>=[];
 const auth=createGitHubAppAuth({appId:'5833389',installationId:'183684460',appSlug:'hafize-umitalgan',privateKeyPath:path,now:()=>now,
 fetchImpl:vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
  calls.push({url:String(url),init});
  if(String(url).endsWith('/access_tokens'))return tokenResponse('ghs_'+'d'.repeat(40),new Date(now+3600000).toISOString());
  if(!new Headers(init?.headers).has('Authorization'))return new Response('{}',{status});
  return new Response(JSON.stringify({id:123456789,login:'hafize-umitalgan[bot]',type:'Bot'}));
 })});
 const [first,second]=await Promise.all([auth.botCommitIdentity(),auth.botCommitIdentity()]);
 expect(first).toEqual({name:'hafize-umitalgan[bot]',email:'123456789+hafize-umitalgan[bot]@users.noreply.github.com'});
 expect(first).toBe(second);expect(calls).toHaveLength(3);
 expect(calls[0]?.url).toBe(calls[2]?.url);
 expect(calls[2]?.url).toBe('https://api.github.com/users/hafize-umitalgan%5Bbot%5D');
 expect(calls[2]?.init?.redirect).toBe('error');
 expect(new Headers(calls[0]?.init?.headers).has('Authorization')).toBe(false);
 expect(new Headers(calls[2]?.init?.headers).get('Authorization')).toBe('Bearer ghs_'+'d'.repeat(40));
 await auth.botCommitIdentity();expect(calls).toHaveLength(3);
 await expect(auth.authenticatedFetch('https://api.github.com/users/another-app')).rejects.toMatchObject({code:'GITHUB_APP_ENDPOINT_BLOCKED'});
});
it('rejects a wrong bot after authenticated fallback',async()=>{
 const {path}=fixture();const now=Date.parse('2026-11-19T12:00:00Z');
 const auth=createGitHubAppAuth({appId:'5833389',installationId:'183684460',appSlug:'hafize-umitalgan',privateKeyPath:path,now:()=>now,
 fetchImpl:vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>String(url).endsWith('/access_tokens')
 ?tokenResponse('ghs_'+'e'.repeat(40),new Date(now+3600000).toISOString())
 :new Headers(init?.headers).has('Authorization')?new Response(JSON.stringify({id:123,login:'another-app[bot]',type:'Bot'})):new Response('{}',{status:403}))});
 await expect(auth.botCommitIdentity()).rejects.toMatchObject({code:'GITHUB_APP_BOT_IDENTITY_INVALID'});
});

it('creates only private dedicated repositories with a separate creation-only token',async()=>{
 const {path}=fixture(),repository='umitalgan061-sudo/site-test';
 const calls:string[]=[];
 const fetchImpl=vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
  const u=String(url);calls.push(u);expect(init?.redirect).toBe('error');
  if(u.endsWith('/installations/183684460'))return Response.json({id:183684460,account:{login:'umitalgan061-sudo',type:'User'},permissions:{repository_creation:'write'}});
  if(u.endsWith('/access_tokens')){
   expect(JSON.parse(String(init?.body))).toEqual({permissions:{repository_creation:'write',metadata:'read'}});
   return Response.json({token:'mock-creation-'+ 'a'.repeat(30),permissions:{repository_creation:'write',metadata:'read'}});
  }
  expect(u).toBe('https://api.github.com/user/repos');
  expect(init?.method).toBe('POST');
  expect(JSON.parse(String(init?.body))).toMatchObject({name:'site-test',private:true,auto_init:true});
  return Response.json({id:123,full_name:repository,private:true,owner:{login:'umitalgan061-sudo'},default_branch:'main'},{status:201});
 });
 const auth=createGitHubAppAuth({appId:'5833389',installationId:'183684460',privateKeyPath:path,fetchImpl});
 await expect(auth.authenticatedFetch('https://api.github.com/user/repos')).rejects.toMatchObject({code:'GITHUB_APP_ENDPOINT_BLOCKED'});
 await expect(auth.createDedicatedSiteRepository('umitalgan061-sudo/hafize')).rejects.toMatchObject({code:'SITE_REPO_NAME_NOT_ALLOWED'});
 expect(calls).toHaveLength(0);
 expect(await auth.createDedicatedSiteRepository(repository)).toMatchObject({repository,private:true,created:true,repositoryId:123});
 expect(calls).toHaveLength(3);
});
it('refuses mismatched installation or missing narrow permission before creating anything',async()=>{
 const {path}=fixture();
 for(const info of [{id:183684460,account:{login:'other',type:'User'},permissions:{repository_creation:'write'}},{id:183684460,account:{login:'umitalgan061-sudo',type:'User'},permissions:{administration:'write'}}]){
  const fetchImpl=vi.fn(async()=>Response.json(info));
  const auth=createGitHubAppAuth({appId:'5833389',installationId:'183684460',privateKeyPath:path,fetchImpl});
  await expect(auth.createDedicatedSiteRepository('umitalgan061-sudo/site-test')).rejects.toBeDefined();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
 }
});

describe('installation token recovery', () => {
  it('refreshes a rejected token once for concurrent read requests', async () => {
    const {path}=fixture(), now=Date.parse('2026-11-19T12:00:00Z');
    let exchanges=0, reads=0;
    const auth=createGitHubAppAuth({appId:5833389,installationId:183684460,privateKeyPath:path,now:()=>now,
      fetchImpl:vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
        if(String(input).endsWith('/access_tokens')){
          exchanges++;
          expect(init?.redirect).toBe('error');
          expect(init?.signal).toBeDefined();
          return tokenResponse('ghs_'+String(exchanges).repeat(40),new Date(now+3600000).toISOString());
        }
        reads++;
        return new Response('{}',{status:new Headers(init?.headers).get('Authorization')==='Bearer ghs_'+'1'.repeat(40)?401:200});
      })
    });
    const url='https://api.github.com/repos/owner/repo';
    const replies=await Promise.all([auth.authenticatedFetch(url),auth.authenticatedFetch(url)]);
    expect(replies.map(r=>r.status)).toEqual([200,200]);
    expect(exchanges).toBe(2);
    expect(reads).toBe(4);
  });
  it('never replays a mutation or retries an authorization denial',async()=>{
    const {path}=fixture(), now=Date.parse('2026-11-19T12:00:00Z');
    let exchanges=0, calls=0;
    const auth=createGitHubAppAuth({appId:5833389,installationId:183684460,privateKeyPath:path,now:()=>now,
      fetchImpl:vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
        if(String(input).endsWith('/access_tokens')){
          exchanges++;
          return tokenResponse('ghs_'+String(exchanges).repeat(40),new Date(now+3600000).toISOString());
        }
        calls++;
        return new Response('{}',{status:init?.method==='PUT'?401:403});
      })
    });
    const url='https://api.github.com/repos/owner/repo/contents/a.js';
    expect((await auth.authenticatedFetch(url,{method:'PUT',body:'{}'})).status).toBe(401);
    expect(calls).toBe(1);
    expect((await auth.authenticatedFetch(url)).status).toBe(403);
    expect(calls).toBe(2);
    expect(exchanges).toBe(2);
    const controller=new AbortController();controller.abort();
    await expect(auth.authenticatedFetch(url,{signal:controller.signal})).rejects.toBeDefined();
    expect(calls).toBe(2);
  });
});
