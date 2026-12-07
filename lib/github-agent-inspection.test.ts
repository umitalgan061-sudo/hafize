import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createGitHubAgentInspection } from './github-agent-inspection.ts';
import { createGitHubWorkspaceReader } from './github-workspace.ts';
import { createGitHubWorkspaceExtra } from './github-workspace-extra.ts';
import { createGitHubWorkspaceDetails } from './github-workspace-details.ts';

const repository = 'owner/example';
const sha = 'a'.repeat(40);
function fixture() {
  const fetchImpl = vi.fn(async (url: URL | string, init?: RequestInit) => {
    expect(init?.method).toBe('GET');
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
    const u = new URL(String(url));
    expect(u.origin).toBe('https://api.github.com');
    let data: unknown = { name: 'example', full_name: repository, default_branch: 'main', visibility: 'public' };
    if (u.pathname.includes('/contents')) data = [{ name: 'index.html', path: 'borsa-gunlugu/index.html', type: 'file', sha }];
    if (u.pathname.endsWith('/commits')) data = [{ sha, commit: { message: 'main revision' } }];
    if (u.pathname.endsWith('/pulls')) data = [];
    if (u.pathname.endsWith('/issues/12')) data = {number:12,title:'AR task',state:'open',body:'Implement camera. Authorization: Bearer abcdefghijkl'};
    if (u.pathname.endsWith('/pulls/64')) data = { number: 64, title: 'fix', state: 'closed', merged: true, merge_commit_sha: sha, head: { ref: 'feature', sha }, base: { ref: 'main', sha }, html_url: 'https://github.com/owner/example/pull/64' };
    if (u.pathname.endsWith('/actions/runs')) {
      expect(u.searchParams.get('head_sha')).toBe(sha);
      data = { total_count: 2, workflow_runs: [{ id: 1, head_sha: sha, status: 'completed', conclusion: 'success' }, { id: 2, head_sha: 'b'.repeat(40), status: 'completed', conclusion: 'success' }] };
    }
    return new Response(JSON.stringify(data), { status: 200 });
  }) as unknown as typeof fetch;
  const opts = { token: '', allowPublicRead: true, allowedRepositories: [repository], fetchImpl };
  const inspect = createGitHubAgentInspection({ ...opts, reader: createGitHubWorkspaceReader(opts), extra: createGitHubWorkspaceExtra(opts), details: createGitHubWorkspaceDetails(opts) });
  return { inspect, fetchImpl };
}
describe('GitHub agent inspection', () => {
  it('reads repository and real merged PR evidence without credentials', async () => {
    const { inspect } = fixture();
    expect(await inspect({ action: 'repo', repository })).toMatchObject({ defaultBranch: 'main', visibility: 'public' });
    expect(await inspect({ action: 'pull', repository, number: 64 })).toMatchObject({ merged: true, mergeCommitSha: sha, headSha: sha });
  });
  it('rejects external repositories, write actions, arbitrary URLs and ambiguous SHA', async () => {
    const { inspect, fetchImpl } = fixture();
    for (const args of [{ action: 'repo', repository: 'other/repo' }, { action: 'merge', repository }, { action: 'repo', repository, url: 'https://example.com' }, { action: 'checks', repository, sha: 'main' }]) await expect(inspect(args)).rejects.toBeDefined();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('returns only CI evidence for the exact requested SHA', async () => {
    const { inspect } = fixture();
    const result = await inspect({ action: 'checks', repository, sha });
    expect(result).toMatchObject({ sha, observedRunCount: 1, totalCount: 2, runs: [{ id: 1, headSha: sha, conclusion: 'success' }] });
  });
});

it('discovers source directory, branch, current commit and open PRs in one bounded read', async()=> {
 const { inspect, fetchImpl } = fixture();
 const result = await inspect({action:'project',repository,path:'borsa-gunlugu/'});
 expect(result).toMatchObject({ref:'main',directory:{ok:true,value:{path:'borsa-gunlugu'}},root:{ok:true},commits:{ok:true,value:{commits:[{sha}]}},pulls:{ok:true,value:{pullRequests:[]}},partial:false});
 expect(fetchImpl).toHaveBeenCalledTimes(5);
 expect(await inspect({action:'directory',repository,path:'.'})).toMatchObject({path:''});
 await expect(inspect({action:'project',repository:'other/repo',path:'borsa-gunlugu/'})).rejects.toMatchObject({code:'GITHUB_REPO_NOT_ALLOWED'});
});

it('waits only for exact SHA evidence and does not treat partial run lists as complete',async()=>{
 const {inspect,fetchImpl}=fixture();
 const result=await inspect({action:'wait_checks',repository,sha,waitSeconds:1});
 expect(result).toMatchObject({wait:{complete:false,observedSuccess:false,timedOut:true}});
 expect(fetchImpl).toHaveBeenCalledTimes(2);
 const abort=new AbortController();abort.abort();await expect(inspect({action:'wait_checks',repository,sha},abort.signal)).rejects.toBeDefined();
});

it('accepts known empty optional placeholders, but never unknown fields or meaningful extras',async()=>{
 const {inspect,fetchImpl}=fixture();
 expect(await inspect({action:'repo',repository,path:null,sha:'',ref:null,number:null,waitSeconds:null})).toMatchObject({defaultBranch:'main'});
 expect(await inspect({action:'checks',repository,sha,workflowPath:null,base:'',head:null})).toMatchObject({sha});
 const before=vi.mocked(fetchImpl).mock.calls.length;
 for(const args of [{action:'repo',repository,url:null},{action:'repo',repository,sha},{action:'merge',repository,ref:null},{action:'checks',repository,sha:null},{action:'repo',repository:'other/repo',path:null}]){
  await expect(inspect(args)).rejects.toBeDefined();
 }
 expect(fetchImpl).toHaveBeenCalledTimes(before);
});
it('preflights the exact named feature ref without silently falling back to main',async()=>{
 const {inspect,fetchImpl}=fixture();
 const ref='hafize/auto-example';
 const out=await inspect({action:'project',repository,ref,path:'borsa-gunlugu/'});
 expect(out).toMatchObject({ref,commits:{ok:true},directory:{ok:true}});
 const urls=vi.mocked(fetchImpl).mock.calls.map(([url])=>new URL(String(url)));
 expect(urls.filter(u=>u.pathname.includes('/contents')).every(u=>u.searchParams.get('ref')===ref)).toBe(true);
 expect(urls.find(u=>u.pathname.endsWith('/commits'))?.searchParams.get('sha')).toBe(ref);
 await expect(inspect({action:'project',repository,ref:42})).rejects.toMatchObject({code:'INVALID_GITHUB_REF'});
});


it('exposes site_check only to configured static repositories and exact immutable commits',async()=>{
 const site='umitalgan061-sudo/site-dental',treeSha='b'.repeat(40);
 const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
  expect(init?.method).toBe('GET');
  return new Response(JSON.stringify(String(url).includes('/git/commits/')?{sha,tree:{sha:treeSha}}:{sha:treeSha,truncated:false,tree:[{path:'public/index.html',type:'blob',mode:'100644',size:20}]}));
 });
 const opts={token:'',allowPublicRead:true,allowedRepositories:[repository,site],staticSiteRepositories:[site],fetchImpl};
 const inspect=createGitHubAgentInspection({...opts,reader:createGitHubWorkspaceReader(opts),extra:createGitHubWorkspaceExtra(opts),details:createGitHubWorkspaceDetails(opts)});
 await expect(inspect({action:'site_check',repository,sha})).rejects.toMatchObject({code:'GITHUB_REPO_NOT_ALLOWED'});
 await expect(inspect({action:'site_check',repository:site,sha:'main'})).rejects.toMatchObject({code:'INVALID_GITHUB_REF'});
 expect(fetchImpl).not.toHaveBeenCalled();
 expect(await inspect({action:'site_check',repository:site,sha})).toMatchObject({sha,inventoryReady:true,deployed:false});
 expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it('reads a numbered issue without guessing file paths and redacts credential-like content', async () => {
  const {inspect,fetchImpl}=fixture();
  const result=await inspect({action:'issue',repository,number:12});
  expect(result).toMatchObject({repository,number:12,title:'AR task',state:'open',url:'https://github.com/owner/example/issues/12',truncated:false});
  expect(result).toHaveProperty('body',expect.stringContaining('Implement camera.'));
  expect(JSON.stringify(result)).not.toContain('abcdefghijkl');
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  for(const args of [{action:'issue',repository,number:0},{action:'issue',repository,number:'12'},{action:'issue',repository:'other/repo',number:12},{action:'issue',repository,number:12,path:'index.html'}]) await expect(inspect(args)).rejects.toBeDefined();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it('audits exact verified blobs only inside configured static repos',async()=>{
 const site='umitalgan061-sudo/site-dental',treeSha='b'.repeat(40),bytes=Buffer.from('<html><h1>Demo</h1><img src="missing.svg"></html>');
 const blobSha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 const fetchImpl=vi.fn(async(url:URL|string,init?:RequestInit)=>{
  expect(init?.method).toBe('GET');
  const u=String(url);
  return Response.json(u.includes('/git/commits/')?{sha,tree:{sha:treeSha}}:u.includes('/git/trees/')?{sha:treeSha,truncated:false,tree:[{path:'public/index.html',type:'blob',mode:'100644',size:bytes.length,sha:blobSha}]}:{sha:blobSha,encoding:'base64',size:bytes.length,content:bytes.toString('base64')});
 });
 const opts={token:'',allowPublicRead:true,allowedRepositories:[repository,site],staticSiteRepositories:[site],fetchImpl};
 const inspect=createGitHubAgentInspection({...opts,reader:createGitHubWorkspaceReader(opts),extra:createGitHubWorkspaceExtra(opts),details:createGitHubWorkspaceDetails(opts)});
 await expect(inspect({action:'site_audit',repository,sha})).rejects.toMatchObject({code:'GITHUB_REPO_NOT_ALLOWED'});
 await expect(inspect({action:'site_audit',repository:site,sha:'main'})).rejects.toMatchObject({code:'INVALID_GITHUB_REF'});
 expect(fetchImpl).not.toHaveBeenCalled();
 expect(await inspect({action:'site_audit',repository:site,sha})).toMatchObject({repository:site,sha,staticAuditPassed:false,browserTested:false,deployed:false,issues:expect.arrayContaining([expect.objectContaining({code:'LOCAL_RESOURCE_MISSING'})])});
 expect(fetchImpl).toHaveBeenCalledTimes(3);
});

it('resolves an explicit PR to its immutable head for directory and commit evidence',async()=>{
 const {inspect,fetchImpl}=fixture();
 const out=await inspect({action:'project',repository,number:64,path:'borsa-gunlugu/'});
 expect(out).toMatchObject({ref:sha,selectedPull:{number:64,head:'feature',headSha:sha},directory:{ok:true},commits:{ok:true}});
 const urls=vi.mocked(fetchImpl).mock.calls.map(([url])=>new URL(String(url)));
 expect(urls.filter(u=>u.pathname.includes('/contents')).every(u=>u.searchParams.get('ref')===sha)).toBe(true);
 expect(urls.find(u=>u.pathname.endsWith('/commits'))?.searchParams.get('sha')).toBe(sha);
 await expect(inspect({action:'project',repository,number:64,ref:'main'})).rejects.toMatchObject({code:'INVALID_GITHUB_ARGUMENTS'});
});

it('reads diagnostics only for the exact failed job, run, repository and SHA',async()=>{
 const fetchImpl=vi.fn(async (url:RequestInfo|URL,init?:RequestInit)=>{
  expect(init?.method).toBe('GET');
  if(String(url).endsWith('/logs')){expect(init?.redirect).toBe('manual');return new Response('Timeout 30000ms exceeded.\nat /home/runner/work/example/example/scripts/browser-smoke.mjs:27:14');}
  return Response.json({id:42,run_id:123,head_sha:sha,status:'completed',conclusion:'failure'});
 });
 const opts={token:'',allowPublicRead:true,allowedRepositories:[repository],fetchImpl};
 const inspect=createGitHubAgentInspection({...opts,reader:createGitHubWorkspaceReader(opts),extra:createGitHubWorkspaceExtra(opts),details:createGitHubWorkspaceDetails(opts)});
 const args={action:'job_failure',repository,sha,jobId:42,runId:123};
 expect(await inspect(args)).toMatchObject({sha,jobId:42,runId:123,findings:[{code:'TIMEOUT',timeoutMs:30000,path:'scripts/browser-smoke.mjs',line:27,column:14}]});
 await expect(inspect({...args,sha:'b'.repeat(40)})).rejects.toMatchObject({code:'GITHUB_JOB_EVIDENCE_MISMATCH'});
 await expect(inspect({...args,repository:'other/repo'})).rejects.toMatchObject({code:'GITHUB_REPO_NOT_ALLOWED'});
 expect(fetchImpl).toHaveBeenCalledTimes(3);
});

it('retries a temporary GitHub read failure but not authorization denial',async()=>{
 const {inspect,fetchImpl}=fixture();
 vi.mocked(fetchImpl).mockResolvedValueOnce(new Response('{}',{status:503}));
 await expect(inspect({action:'checks',repository,sha})).resolves.toMatchObject({sha});
 expect(fetchImpl).toHaveBeenCalledTimes(2);
 vi.mocked(fetchImpl).mockResolvedValueOnce(new Response('{}',{status:403}));
 await expect(inspect({action:'checks',repository,sha})).rejects.toMatchObject({code:'GITHUB_READ_FAILED',status:403});
 expect(fetchImpl).toHaveBeenCalledTimes(3);
});
