import { describe, expect, it } from 'vitest';
import {
  createGitHubWorkspaceWriter,
  GitHubWorkspaceWriteError
} from './github-workspace-write.ts';

const jsonResponse = (value: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  async json() { return value; }
}) as Response;

function makeWriter(
  fetchImpl: typeof fetch,
  allowed = ['owner/repo']
) {
  return createGitHubWorkspaceWriter({
    token: 'github-test-token',
    allowedRepositories: allowed,
    fetchImpl
  });
}

describe('github workspace safe write core', () => {
  it('requires explicit approval before issuing a ticket', () => {
    const writer = makeWriter(async () => jsonResponse({}));
    expect(() => writer.issueApproval('branch', {
      repository: 'owner/repo',
      branch: 'feature/x',
      fromRef: 'main',
    }, false)).toThrowError(new GitHubWorkspaceWriteError('GITHUB_WRITE_APPROVAL_REQUIRED', 428));
  });

  it('does not call upstream while creating an approval ticket', () => {
    let calls = 0;
    const writer = makeWriter(async () => {
      calls += 1;
      return jsonResponse({});
    });
    const ticket = writer.issueApproval('branch', {
      repository: 'owner/repo',
      branch: 'feature/x',
      fromRef: 'main',
    }, true);
    expect(ticket.ticket).toMatch(/^[0-9a-f]{48}$/);
    expect(calls).toBe(0);
  });

  it('binds an approval ticket to the exact payload', async () => {
    const writer = makeWriter(async () => jsonResponse({}));
    const ticket = writer.issueApproval('branch', {
      repository: 'owner/repo',
      branch: 'feature/x',
      fromRef: 'main',
    }, true);
    await expect(writer.createBranch(ticket.ticket, {
      repository: 'owner/repo',
      branch: 'feature/changed',
      fromRef: 'main'
    })).rejects.toMatchObject({ code: 'GITHUB_WRITE_APPROVAL_MISMATCH', status: 409 });
  });

  it('consumes a ticket so it cannot be replayed', async () => {
    const calls: URL[] = [];
    const writer = makeWriter(async (url) => {
      calls.push(url);
      if (url.pathname.endsWith('/commits/main')) return jsonResponse({ sha: 'a'.repeat(40) });
      return jsonResponse({ ref: 'refs/heads/feature/x',object:{type:'commit',sha:'a'.repeat(40)} });
    });
    const ticket = writer.issueApproval('branch', {
      repository: 'owner/repo',
      branch: 'feature/x',
      fromRef: 'main',
    }, true);
    await expect(writer.createBranch(ticket.ticket, {
      repository: 'owner/repo',
      branch: 'feature/x',
      fromRef: 'main'
    })).resolves.toMatchObject({ branch: 'feature/x' });
    expect(calls).toHaveLength(2);
    await expect(writer.createBranch(ticket.ticket, {
      repository: 'owner/repo',
      branch: 'feature/x',
      fromRef: 'main'
    })).rejects.toMatchObject({
      code: 'GITHUB_WRITE_APPROVAL_EXPIRED',
      status: 409
    });
  });

  it('blocks repositories outside the write allowlist', () => {
    const writer = makeWriter(async () => jsonResponse({}), ['owner/allowed']);
    expect(() => writer.issueApproval('branch', {
      repository: 'owner/repo',
      branch: 'feature/x',
      fromRef: 'main',
    }, true)).toThrowError(new GitHubWorkspaceWriteError('GITHUB_REPO_NOT_ALLOWED', 403));
  });

  it('accepts branch refs with slashes but rejects unsafe ref syntax', () => {
    const writer = makeWriter(async () => jsonResponse({}));
    expect(writer.normalizeInput('branch', {
      repository: 'owner/repo',
      branch: 'feature/github-write',
      fromRef: 'release/2026.09'
    })).toMatchObject({ branch: 'feature/github-write', fromRef: 'release/2026.09' });
    expect(() => writer.normalizeInput('branch', {
      repository: 'owner/repo',
      branch: 'feature/../escape',
      fromRef: 'main'
    })).toThrowError(GitHubWorkspaceWriteError);
    expect(() => writer.normalizeInput('branch', {
      repository: 'owner/repo',
      branch: 'feature@{bad}',
      fromRef: 'main'
    })).toThrowError(GitHubWorkspaceWriteError);
  });

  it('blocks sensitive and workflow paths', () => {
    const writer = makeWriter(async () => jsonResponse({}));
    const base = {
      repository: 'owner/repo',
      branch: 'feature/write',
      message: 'feat: add file',
      content: 'safe content'
    };
    expect(() => writer.normalizeInput('file', { ...base, path: '.env' }))
      .toThrowError(new GitHubWorkspaceWriteError('GITHUB_SENSITIVE_PATH_BLOCKED', 403));
    expect(() => writer.normalizeInput('file', { ...base, path: '.github/workflows/build.yml' }))
      .toThrowError(new GitHubWorkspaceWriteError('GITHUB_WORKFLOW_PATH_BLOCKED', 403));
    expect(() => writer.normalizeInput('file', { ...base, path: 'docs/private.key' }))
      .toThrowError(new GitHubWorkspaceWriteError('GITHUB_SENSITIVE_PATH_BLOCKED', 403));
  });

  it('blocks plaintext credentials in content and commit messages', () => {
    const writer = makeWriter(async () => jsonResponse({}));
    expect(() => writer.normalizeInput('file', {
      repository: 'owner/repo',
      branch: 'feature/write',
      path: 'src/config.ts',
      message: 'feat: add secret',
      content: 'API_KEY = "not-for-commit"'
    })).toThrowError(new GitHubWorkspaceWriteError('GITHUB_CONTENT_CREDENTIAL_BLOCKED', 403));
    expect(() => writer.normalizeInput('file', {
      repository: 'owner/repo',
      branch: 'feature/write',
      path: 'src/example.ts',
      message: 'Authorization: Bearer abcdefgh12345678',
      content: 'export const value = 1;'
    })).toThrowError(new GitHubWorkspaceWriteError('GITHUB_CONTENT_CREDENTIAL_BLOCKED', 403));
  });

  it('normalizes a new file and an explicit update SHA', () => {
    const writer = makeWriter(async () => jsonResponse({}));
    expect(writer.normalizeInput('file', {
      repository: 'owner/repo',
      branch: 'feature/write',
      path: 'src/example.ts',
      message: 'feat: add example',
      content: 'export const value = 1;'
    })).toMatchObject({ existingSha: '' });
    expect(writer.normalizeInput('file', {
      repository: 'owner/repo',
      branch: 'feature/write',
      path: 'src/example.ts',
      message: 'feat: update example',
      content: 'export const value = 2;',
      existingSha: 'a'.repeat(40)
    })).toMatchObject({ existingSha: 'a'.repeat(40) });
  });

  it('blocks direct commits to the repository default branch', async () => {
    const writer = makeWriter(async (url) => {
      if (url.pathname === '/repos/owner/repo') return jsonResponse({ default_branch: 'main' });
      return jsonResponse({});
    });
    const ticket = writer.issueApproval('file', {
      repository: 'owner/repo',
      branch: 'main',
      path: 'src/example.ts',
      message: 'feat: example',
      content: 'export const value = 1;',
    }, true);
    await expect(writer.commitFile(ticket.ticket, {
      repository: 'owner/repo',
      branch: 'main',
      path: 'src/example.ts',
      message: 'feat: example',
      content: 'export const value = 1;'
    })).rejects.toMatchObject({
      code: 'GITHUB_DEFAULT_BRANCH_BLOCKED',
      status: 403
    });
  });

  it('creates a branch from a resolved ref SHA', async () => {
    const requests: Array<{ url: URL; init: RequestInit }> = [];
    const writer = makeWriter(async (url, init) => {
      requests.push({ url, init });
      if (url.pathname.endsWith('/commits/main')) return jsonResponse({ sha: 'b'.repeat(40) });
      return jsonResponse({ ref: 'refs/heads/feature/demo',object:{type:'commit',sha:'b'.repeat(40)} });
    });
    const ticket = writer.issueApproval('branch', {
      repository: 'owner/repo',
      branch: 'feature/demo',
      fromRef: 'main',
    }, true);
    const result = await writer.createBranch(ticket.ticket, {
      repository: 'owner/repo',
      branch: 'feature/demo',
      fromRef: 'main'
    });
    expect(result).toMatchObject({ branch: 'feature/demo', fromSha: 'b'.repeat(40) });
    expect(requests[0]?.init.method).toBe('GET');
    expect(requests[1]?.init.method).toBe('POST');
    expect(JSON.parse(String(requests[1]?.init.body))).toEqual({
      ref: 'refs/heads/feature/demo',
      sha: 'b'.repeat(40)
    });
  });

  it('creates a file commit through the contents API using base64', async () => {
    const requests: Array<{ url: URL; init: RequestInit }> = [];
    const writer = makeWriter(async (url, init) => {
      requests.push({ url, init });
      if (url.pathname === '/repos/owner/repo') return jsonResponse({ default_branch: 'main' });
      return jsonResponse({
        commit: {
          sha: 'c'.repeat(40),
          html_url: 'https://github.com/owner/repo/commit/' + 'c'.repeat(40)
        }
      });
    });
    const ticket = writer.issueApproval('file', {
      repository: 'owner/repo',
      branch: 'feature/write',
      path: 'src/example.ts',
      message: 'feat: add example',
      content: 'export const value = 1;',
    }, true);
    const result = await writer.commitFile(ticket.ticket, {
      repository: 'owner/repo',
      branch: 'feature/write',
      path: 'src/example.ts',
      message: 'feat: add example',
      content: 'export const value = 1;'
    });
    expect(result).toMatchObject({ commitSha: 'c'.repeat(40), created: true });
    const body = JSON.parse(String(requests.at(-1)?.init.body));
    expect(body).toMatchObject({
      branch: 'feature/write',
      message: 'feat: add example'
    });
    expect(body.content).toBe(Buffer.from('export const value = 1;', 'utf8').toString('base64'));
  });


  it('attributes approved commits to the verified GitHub App bot on the server', async () => {
    const requests: Array<{ url: URL; init: RequestInit }> = [];
    const commitIdentity = vi.fn(async () => ({
      name: 'hafize-umitalgan[bot]',
      email: '123456789+hafize-umitalgan[bot]@users.noreply.github.com'
    }));
    const writer = createGitHubWorkspaceWriter({
      token: 'github-app-test-token',
      allowedRepositories: ['owner/repo'],
      commitIdentity,
      fetchImpl: (async (url: URL, init: RequestInit) => {
        requests.push({ url, init });
        if (url.pathname === '/repos/owner/repo') return jsonResponse({ default_branch: 'main' });
        return jsonResponse({ commit: { sha: 'e'.repeat(40), html_url: 'https://github.com/owner/repo/commit/' + 'e'.repeat(40) } });
      }) as typeof fetch
    });
    const payload = {
      repository: 'owner/repo', branch: 'feature/bot',
      path: 'docs/identity.txt', content: 'Hello', message: 'feat: introduce bot identity'
    };
    const ticket = writer.issueApproval('file', payload, true);
    await writer.commitFile(ticket.ticket, payload);
    const body = JSON.parse(String(requests.at(-1)?.init.body));
    expect(body.author).toEqual(await commitIdentity());
    expect(body.committer).toEqual(await commitIdentity());
    expect(commitIdentity).toHaveBeenCalled();
    expect(requests.at(-1)?.init.method).toBe('PUT');
  });

  it('refuses an unverified bot identity before writing a file', async () => {
    const requests: RequestInit[] = [];
    const writer = createGitHubWorkspaceWriter({
      token: 'github-app-test-token',
      allowedRepositories: ['owner/repo'],
      commitIdentity: async () => ({
        name: 'not-a-bot',
        email: 'someone@example.com'
      }),
      fetchImpl: (async (_url: URL, init: RequestInit) => {
        requests.push(init);
        return jsonResponse({ default_branch: 'main' });
      }) as typeof fetch
    });
    const payload = {
      repository: 'owner/repo', branch: 'feature/bot',
      path: 'docs/identity.txt', content: 'Hello', message: 'feat: introduce bot identity'
    };
    const ticket = writer.issueApproval('file', payload, true);
    await expect(writer.commitFile(ticket.ticket, payload)).rejects.toMatchObject({
      code: 'GITHUB_BOT_IDENTITY_INVALID', status: 503
    });
    expect(requests.filter((entry) => entry.method === 'PUT')).toHaveLength(0);
  });

  it('uses optimistic existing SHA for file updates', async () => {
    const requests: RequestInit[] = [];
    const writer = makeWriter(async (_url, init) => {
      requests.push(init);
      if (_url.pathname === '/repos/owner/repo') return jsonResponse({ default_branch: 'main' });
      return jsonResponse({ commit: { sha: 'd'.repeat(40), html_url: 'https://github.com/owner/repo/commit/d' } });
    });
    const existingSha = 'e'.repeat(40);
    const ticket = writer.issueApproval('file', {
      repository: 'owner/repo',
      branch: 'feature/write',
      path: 'src/example.ts',
      message: 'fix: update example',
      content: 'export const value = 2;',
      existingSha,
    }, true);
    const result = await writer.commitFile(ticket.ticket, {
      repository: 'owner/repo',
      branch: 'feature/write',
      path: 'src/example.ts',
      message: 'fix: update example',
      content: 'export const value = 2;',
      existingSha
    });
    expect(result).toMatchObject({ created: false });
    const body = JSON.parse(String(requests.at(-1)?.body));
    expect(body.sha).toBe(existingSha);
  });

  it('creates a pull request without exposing response details', async () => {
    const writer = makeWriter(async (_url, init) => {
      if(init.method==='GET')return jsonResponse([]);
      expect(init.method).toBe('POST');
      return jsonResponse({
        state:'open',draft:true,head:{ref:'feature/write',sha:'a'.repeat(40),repo:{full_name:'owner/repo'}},base:{ref:'main',repo:{full_name:'owner/repo'}},
        number: 42,
        title: 'feat: demo',
        html_url: 'https://github.com/owner/repo/pull/42',
        body: 'server response that should not be forwarded'
      });
    });
    const ticket = writer.issueApproval('pull', {
      repository: 'owner/repo',
      head: 'feature/write',
      base: 'main',
      title: 'feat: demo',
      body: 'Adds a safe example.',
      draft: true,
    }, true);
    await expect(writer.createPullRequest(ticket.ticket, {
      repository: 'owner/repo',
      head: 'feature/write',
      base: 'main',
      title: 'feat: demo',
      body: 'Adds a safe example.',
      draft: true
    })).resolves.toEqual({
      action: 'pull',
      repository: 'owner/repo',
      number: 42,
      title: 'feat: demo',
      head: 'feature/write',
      base: 'main',
      draft: true,
      htmlUrl: 'https://github.com/owner/repo/pull/42',headSha:'a'.repeat(40)
    });
  });

  it('rejects a pull request from a branch to itself', () => {
    const writer = makeWriter(async () => jsonResponse({}));
    expect(() => writer.normalizeInput('pull', {
      repository: 'owner/repo',
      head: 'feature/write',
      base: 'feature/write',
      title: 'feat: same branch',
      body: '',
      draft: false
    })).toThrowError(GitHubWorkspaceWriteError);
  });

  it('reports an unconfigured writer without contacting GitHub', () => {
    const writer = createGitHubWorkspaceWriter({
      token: '',
      allowedRepositories: ['owner/repo'],
      fetchImpl: async () => jsonResponse({})
    });
    expect(writer.configured()).toBe(false);
    expect(() => writer.issueApproval('branch', {
      repository: 'owner/repo',
      branch: 'feature/x',
      fromRef: 'main',
    }, true)).toThrowError(new GitHubWorkspaceWriteError('GITHUB_NOT_CONFIGURED', 503));
  });

  it('returns bounded limits for client and server contracts', () => {
    const writer = makeWriter(async () => jsonResponse({}));
    expect(writer.limits).toMatchObject({
      maxRepository: 120,
      maxRef: 200,
      maxBranch: 200,
      maxPath: 400,
      maxContent: 1024 * 1024,
      maxCommitMessage: 180,
      maxPrTitle: 240,
      maxPrBody: 4000,
      approvalTtlMs: 120000,
      maxApprovals: 1000
    });
  });
});

describe('GitHub Firebase workflow dispatch approval', () => {
  const repository = 'umitalgan061-sudo/hafize';

  it('requires user approval, checks exact repository, workflow and ref', () => {
    const writer = makeWriter(async () => jsonResponse({}), [repository]);
    expect(() => writer.issueApproval('deploy', { repository }, false))
      .toThrowError(new GitHubWorkspaceWriteError('GITHUB_WRITE_APPROVAL_REQUIRED', 428));
    for (const unsafe of [
      { repository: 'owner/repo' },
      { repository, workflow: 'other.yml' },
      { repository, ref: 'evil' }
    ]) {
      expect(() => writer.issueApproval('deploy', unsafe, true))
        .toThrowError(GitHubWorkspaceWriteError);
    }
  });

  it('dispatches only the fixed live workflow and consumes the approval ticket', async () => {
    const calls: Array<{ url: URL; method?: string; headers?: HeadersInit; body?: string }> = [];
    const writer = makeWriter(async (url, init) => {
      calls.push({ url: new URL(String(url)), method: init?.method, headers: init?.headers, body: String(init?.body || '') });
      return { ok: true, status: 204 } as Response;
    }, [repository]);
    const ticket = writer.issueApproval('deploy', { repository }, true);
    expect(ticket.action).toBe('deploy');
    const result = await writer.dispatchFirebaseDeploy(ticket.ticket, { repository });
    expect(result).toMatchObject({
      action: 'deploy', repository, ref: 'main', workflow: 'firebase-hosting-live.yml', queued: true
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url.origin).toBe('https://api.github.com');
    expect(calls[0].url.pathname).toBe('/repos/umitalgan061-sudo/hafize/actions/workflows/firebase-hosting-live.yml/dispatches');
    expect(calls[0].method).toBe('POST');
    expect(JSON.parse(calls[0].body || '{}')).toEqual({ ref: 'main' });
    await expect(writer.dispatchFirebaseDeploy(ticket.ticket, { repository }))
      .rejects.toMatchObject({ code: 'GITHUB_WRITE_APPROVAL_EXPIRED', status: 409 });
  });

  it('reports missing Actions write permission without claiming a deployment', async () => {
    const writer = makeWriter(async () => ({ ok: false, status: 403 } as Response), [repository]);
    const ticket = writer.issueApproval('deploy', { repository }, true);
    await expect(writer.dispatchFirebaseDeploy(ticket.ticket, { repository }))
      .rejects.toMatchObject({ code: 'GITHUB_WRITE_FAILED', status: 403 });
  });
});

it('reuses the exact existing open PR without posting or changing draft state',async()=>{const methods:string[]=[];const writer=makeWriter(async(_url,init)=>{methods.push(String(init?.method));return jsonResponse([{number:7,state:'open',draft:false,head:{ref:'feature/write',sha:'a'.repeat(40),repo:{full_name:'owner/repo'}},base:{ref:'main',repo:{full_name:'owner/repo'}}}]);});const args={repository:'owner/repo',head:'feature/write',base:'main',title:'test',draft:true};const ticket=writer.issueApproval('pull',args,true);expect(await writer.createPullRequest(ticket.ticket,args)).toMatchObject({number:7,existing:true,draft:false});expect(methods).toEqual(['GET']);});
it('refuses unrelated or ambiguous PR lookup before any mutation',async()=>{const methods:string[]=[];const writer=makeWriter(async(_url,init)=>{methods.push(String(init?.method));return jsonResponse([{number:7,state:'open',draft:true,head:{ref:'feature/write',sha:'a'.repeat(40),repo:{full_name:'other/repo'}},base:{ref:'main',repo:{full_name:'owner/repo'}}}]);});const args={repository:'owner/repo',head:'feature/write',base:'main',title:'test',draft:true};await expect(writer.createPullRequest(writer.issueApproval('pull',args,true).ticket,args)).rejects.toMatchObject({code:'GITHUB_PR_PREFLIGHT_FAILED',status:409});expect(methods).toEqual(['GET']);});
it('recovers lost PR response with a read, never a second POST',async()=>{const methods:string[]=[];const writer=makeWriter(async(_url,init)=>{methods.push(String(init?.method));if(methods.length===1)return jsonResponse([]);if(init?.method==='POST')throw Error('connection lost');return jsonResponse([{number:8,state:'open',draft:true,head:{ref:'feature/write',sha:'a'.repeat(40),repo:{full_name:'owner/repo'}},base:{ref:'main',repo:{full_name:'owner/repo'}}}]);});const args={repository:'owner/repo',head:'feature/write',base:'main',title:'test',draft:true};expect(await writer.createPullRequest(writer.issueApproval('pull',args,true).ticket,args)).toMatchObject({number:8,existing:true});expect(methods).toEqual(['GET','POST','GET']);});
it('rejects a branch response that does not prove the exact expected ref and SHA',async()=>{const writer=makeWriter(async(url)=>url.pathname.endsWith('/commits/main')?jsonResponse({sha:'a'.repeat(40)}):jsonResponse({ref:'refs/heads/feature/other',object:{type:'commit',sha:'a'.repeat(40)}}));const args={repository:'owner/repo',branch:'feature/demo',fromRef:'main'};await expect(writer.createBranch(writer.issueApproval('branch',args,true).ticket,args)).rejects.toMatchObject({code:'INVALID_GITHUB_RESPONSE',status:502});});

describe('Contents API rejection diagnosis',()=>{
 const base={repository:'owner/repo',branch:'hafize/auto-game',path:'src/ar/ARManager.js',message:'edit',content:'export const value = 1;'};
 const currentSha='a'.repeat(40);
 it.each([
  {existingSha:undefined,observed:{type:'file',sha:currentSha},code:'GITHUB_FILE_SHA_REQUIRED',status:409},
  {existingSha:'b'.repeat(40),observed:{type:'file',sha:currentSha},code:'GITHUB_HEAD_MOVED',status:409},
  {existingSha:currentSha,observed:{type:'file',sha:currentSha},code:'GITHUB_WRITE_FAILED',status:422},
  {existingSha:undefined,observed:{type:'dir',sha:currentSha},code:'GITHUB_WRITE_FAILED',status:422},
  {existingSha:undefined,observed:null,code:'GITHUB_WRITE_FAILED',status:422}
 ])('diagnoses $code and never repeats the rejected write',async({existingSha,observed,code,status})=>{
  let puts=0,reads=0;
  const writer=makeWriter(async(url,init)=>{
   if(init?.method==='PUT'){puts++;return jsonResponse({},422);}
   if(url.pathname==='/repos/owner/repo')return jsonResponse({default_branch:'main'});
   expect(url.searchParams.get('ref')).toBe(base.branch);reads++;
   return observed?jsonResponse(observed):jsonResponse({},404);
  });
  const payload={...base,...(existingSha?{existingSha}:{})};
  const ticket=writer.issueApproval('file',payload,true);
  await expect(writer.commitFile(ticket.ticket,payload)).rejects.toMatchObject({code,status});
  expect(puts).toBe(1);expect(reads).toBe(1);
 });
});
