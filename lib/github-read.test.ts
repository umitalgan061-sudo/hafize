import { describe, expect, it } from 'vitest';
import { createGitHubReadFile, GitHubReadError, parseGitHubRepoAllowlist, resolveGitHubReadAllowlist } from './github-read.ts';

function response(payload: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return payload; }
  } as Response;
}

describe('typed GitHub read boundary', () => {
  it('normalizes allowlists', () => {
    expect(parseGitHubRepoAllowlist('umitalgan/a, umitalgan/a, x/y')).toEqual(['umitalgan/a', 'x/y']);
    expect(parseGitHubRepoAllowlist(['a/b', 'a/b'])).toEqual(['a/b']);
  });

  it('enforces repository allowlisting and path safety', async () => {
    const read = createGitHubReadFile({ token: 'secret', allowedRepositories: ['a/b'], fetchImpl: async () => response({
      type: 'file', encoding: 'base64', content: Buffer.from('hello').toString('base64'), sha: 'abc', size: 5
    }) });
    await expect(read({ repository: 'x/y', path: 'README.md' })).rejects.toMatchObject({ code: 'GITHUB_REPO_NOT_ALLOWED', status: 403 });
    await expect(read({ repository: 'a/b', path: '../secret.txt' })).rejects.toMatchObject({ code: 'INVALID_GITHUB_PATH' });
    await expect(read({ repository: 'a/b', path: '.env' })).rejects.toMatchObject({ code: 'SENSITIVE_GITHUB_PATH_BLOCKED', status: 403 });
  });

  it('decodes bounded text content', async () => {
    const read = createGitHubReadFile({
      token: 'token',
      allowedRepositories: ['a/b'],
      maxFileBytes: 5,
      fetchImpl: async () => response({
        type: 'file', encoding: 'base64',
        content: Buffer.from('hello world').toString('base64'),
        sha: 'abc', size: 11
      })
    });
    await expect(read({ repository: 'a/b', path: 'README.md' })).resolves.toMatchObject({
      repository: 'a/b',
      path: 'README.md',
      content: 'hello',
      truncated: true
    });
  });

  it('blocks credential-bearing file content', async () => {
    const read = createGitHubReadFile({
      token: 'token',
      allowedRepositories: ['a/b'],
      fetchImpl: async () => response({
        type: 'file', encoding: 'base64',
        content: Buffer.from('API_KEY=super-secret-value').toString('base64')
      })
    });
    await expect(read({ repository: 'a/b', path: 'README.md' })).rejects.toMatchObject({
      code: 'GITHUB_CONTENT_CREDENTIAL_BLOCKED', status: 403
    });
  });

  it('maps upstream HTTP and invalid payload failures to safe errors', async () => {
    const unavailable = createGitHubReadFile({ token: 'token', allowedRepositories: ['a/b'], fetchImpl: async () => response({}, 500) });
    await expect(unavailable({ repository: 'a/b', path: 'README.md' })).rejects.toMatchObject({ code: 'GITHUB_READ_FAILED', status: 500 });
    const invalid = createGitHubReadFile({ token: 'token', allowedRepositories: ['a/b'], fetchImpl: async () => response({ type: 'blob' }) });
    await expect(invalid({ repository: 'a/b', path: 'README.md' })).rejects.toBeInstanceOf(GitHubReadError);
  });
});

describe('explicit public GitHub read mode', () => {
  it('does not make unauthenticated requests without explicit opt-in', async () => {
    let calls = 0;
    const read = createGitHubReadFile({ allowedRepositories: ['a/b'], fetchImpl: async () => { calls++; return response({}); } });
    await expect(read({ repository: 'a/b', path: 'README.md' })).rejects.toMatchObject({ code: 'GITHUB_NOT_CONFIGURED' });
    expect(calls).toBe(0);
  });
  it('reads only allowlisted public text and never invents a bearer credential', async () => {
    let calls = 0;
    const read = createGitHubReadFile({ allowPublicRead: true, allowedRepositories: ['a/b'], fetchImpl: async (url, init) => {
      calls++;
      expect(String(url)).toContain('https://api.github.com/repos/a/b/contents/');
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      expect(init?.redirect).toBe('error');
      return response({ type: 'file', encoding: 'base64', content: Buffer.from('one\ntwo\nthree\nfour').toString('base64'), sha: 'a'.repeat(40), size: 18 });
    } });
    await expect(read({ repository: 'a/b', path: 'README.md', startLine: 2, endLine: 3 })).resolves.toMatchObject({ content: 'two\nthree', startLine: 2, endLine: 3, totalLines: 4, truncated: false });
    await expect(read({ repository: 'outside/repo', path: 'README.md' })).rejects.toMatchObject({ code: 'GITHUB_REPO_NOT_ALLOWED' });
    await expect(read({ repository: 'a/b', path: '.env' })).rejects.toMatchObject({ code: 'SENSITIVE_GITHUB_PATH_BLOCKED' });
    await expect(read({ repository: 'a/b', path: 'README.md', startLine: 1, endLine: 1001 })).rejects.toMatchObject({ code: 'INVALID_GITHUB_LINE_RANGE' });
    expect(calls).toBe(1);
  });
  it('checks the entire ranged file for credentials before returning a window', async () => {
    const read = createGitHubReadFile({ allowPublicRead: true, allowedRepositories: ['a/b'], fetchImpl: async () => response({ type: 'file', encoding: 'base64', content: Buffer.from('hello\nAPI_KEY=super-secret-value').toString('base64') }) });
    await expect(read({ repository: 'a/b', path: 'README.md', startLine: 1, endLine: 1 })).rejects.toMatchObject({ code: 'GITHUB_CONTENT_CREDENTIAL_BLOCKED' });
  });
});

describe('explicit scoped Hafize self read', () => {
  it('is off by default, adds only Hafize when enabled, and preserves configured repositories', () => {
    const env = { HAFIZE_GITHUB_READ_REPOS: 'a/b', HAFIZE_GITHUB_EXTRA_READ_REPOS: 'c/d', HAFIZE_GITHUB_WRITE_REPOS: 'x/y' };
    expect(resolveGitHubReadAllowlist(env)).toEqual(['a/b','c/d']);
    expect(resolveGitHubReadAllowlist({...env,HAFIZE_GITHUB_SELF_READ:'true'})).toEqual(['a/b','c/d','umitalgan061-sudo/hafize']);
    expect(resolveGitHubReadAllowlist({...env,HAFIZE_GITHUB_SELF_READ:'false'})).toEqual(['a/b','c/d']);
  });
  it('preserves credential and repository boundaries in self-read mode', async () => {
    let calls = 0;
    const read = createGitHubReadFile({allowPublicRead:true,allowedRepositories:resolveGitHubReadAllowlist({HAFIZE_GITHUB_SELF_READ:'true'}),fetchImpl:async()=>{calls++;return response({type:'file',encoding:'base64',content:Buffer.from('README').toString('base64'),sha:'abc',size:6});}});
    await expect(read({repository:'umitalgan061-sudo/hafize',path:'README.md'})).resolves.toMatchObject({content:'README',sha:'abc'});
    await expect(read({repository:'umitalgan061-sudo/retake',path:'README.md'})).rejects.toMatchObject({code:'GITHUB_REPO_NOT_ALLOWED'});
    await expect(read({repository:'umitalgan061-sudo/hafize',path:'.env'})).rejects.toMatchObject({code:'SENSITIVE_GITHUB_PATH_BLOCKED'});
    expect(calls).toBe(1);
  });
});

it('reads nonliteral source references while blocking actual credentials and scanning beyond the returned window', async()=>{
 const safe = "const SCHEDULE_AUTH_TOKEN = process.env.HAFIZE_SCHEDULE_AUTH_TOKEN || '';";
 const read=createGitHubReadFile({allowPublicRead:true,allowedRepositories:['a/b'],fetchImpl:async()=>response({type:'file',encoding:'base64',content:Buffer.from(safe).toString('base64')})});
 await expect(read({repository:'a/b',path:'server.ts',startLine:1,endLine:1})).resolves.toMatchObject({content:safe});
 const blocked=createGitHubReadFile({allowPublicRead:true,allowedRepositories:['a/b'],maxFileBytes:5,fetchImpl:async()=>response({type:'file',encoding:'base64',content:Buffer.from(safe+'\nAPI_KEY=super-secret-value').toString('base64')})});
 await expect(blocked({repository:'a/b',path:'server.ts'})).rejects.toMatchObject({code:'GITHUB_CONTENT_CREDENTIAL_BLOCKED'});
});

describe('read cancellation and provider placeholders',()=>{
  it('propagates the caller signal and does not send a cancelled read',async()=>{
    let calls=0;
    const controller=new AbortController();
    const read=createGitHubReadFile({allowPublicRead:true,allowedRepositories:['a/b'],fetchImpl:async(_url,init)=>{
      calls++;
      expect(init?.signal).toBeDefined();
      controller.abort();
      expect(init?.signal?.aborted).toBe(true);
      return response({type:'file',encoding:'base64',content:Buffer.from('hello').toString('base64')});
    }});
    await expect(read({repository:'a/b',path:'README.md'},controller.signal)).rejects.toBeDefined();
    await expect(read({repository:'a/b',path:'README.md'},controller.signal)).rejects.toBeDefined();
    expect(calls).toBe(1);
  });
  it('treats null optional range fields as omitted',async()=>{
    const read=createGitHubReadFile({allowPublicRead:true,allowedRepositories:['a/b'],fetchImpl:async()=>response({type:'file',encoding:'base64',content:Buffer.from('hello').toString('base64')})});
    const result=await read({repository:'a/b',path:'README.md',startLine:null,endLine:null});
    expect(result.content).toBe('hello');
    expect(result).not.toHaveProperty('totalLines');
  });
});
