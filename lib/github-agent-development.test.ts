import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createGitHubAgentDevelopment, GitHubDevelopmentInputError } from './github-agent-development.ts';
import { createGitHubWorkspaceWriter } from './github-workspace-write.ts';

type Writer = ReturnType<typeof createGitHubWorkspaceWriter>;
const REPOSITORY = 'umitalgan061-sudo/hafize';
const BRANCH = 'hafize/auto-safe-change';

function fixture() {
  const writer = {
    configured: vi.fn(() => true),
    normalizeInput: vi.fn((_kind: unknown, input: unknown) => input),
    issueApproval: vi.fn(() => ({ ticket: 'single-use-ticket' })),
    createBranch: vi.fn(async () => ({ action: 'branch', branch: BRANCH })),
    commitFile: vi.fn(async () => ({ action: 'file', branch: BRANCH })),
    prepareFilePatch: vi.fn(async (input: Record<string,unknown>) => ({...input, content:'// complete preserved content'})),
    verifyFileCommit: vi.fn(async (_input: unknown, result: object) => ({...result,verified:true})),
    createPullRequest: vi.fn(async () => ({ action: 'pull', draft: false }))
  };
  const tool = createGitHubAgentDevelopment({
    writer: writer as unknown as Writer,
    allowedRepositories: [REPOSITORY]
  });
  const requestApproval = vi.fn(async () => true);
  return { writer, tool, requestApproval };
}

describe('GitHub App agent development boundary', () => {
  it('exposes readiness only with an allowlisted and configured writer', () => {
    const { tool, writer } = fixture();
    expect(tool.enabled()).toBe(true);
    writer.configured.mockReturnValue(false);
    expect(tool.enabled()).toBe(false);
    expect(createGitHubAgentDevelopment({ writer: writer as unknown as Writer, allowedRepositories: [] }).enabled()).toBe(false);
  });

  it('requires the interactive approval channel before a write', async () => {
    const { tool, writer } = fixture();
    await expect(tool.execute({ operation: 'branch', repository: REPOSITORY, branch: BRANCH }, {}))
      .rejects.toMatchObject({ code: 'GITHUB_WRITE_APPROVAL_REQUIRED' });
    expect(writer.issueApproval).not.toHaveBeenCalled();
  });

  it('uses standing owner approval for feature branch and draft PR without a separate prompt', async () => {
    const { tool, writer, requestApproval } = fixture();
    const result = await tool.execute({
      operation: 'branch', repository: REPOSITORY, branch: BRANCH
    }, { safeAutonomy: true });
    expect(result).toMatchObject({ action: 'branch' });
    expect(writer.issueApproval).toHaveBeenCalledWith('branch', {
      repository: REPOSITORY, branch: BRANCH, fromRef: 'main'
    }, true);
    expect(requestApproval).not.toHaveBeenCalled();
    await tool.execute({
      operation: 'pull', repository: REPOSITORY, branch: BRANCH, title: 'Safe review'
    }, { safeAutonomy: true });
    expect(writer.createPullRequest).toHaveBeenCalledWith('single-use-ticket',
      expect.objectContaining({ head: BRANCH, base: 'main', draft: false }));
    expect(requestApproval).not.toHaveBeenCalled();
  });

  it('even in safe autonomy rejects unauthorized repos, branches and arbitrary write controls', async () => {
    const { tool, writer } = fixture();
    await expect(tool.execute({
      operation: 'file', repository: REPOSITORY, branch: 'main',
      path: 'src/safe.ts', message: 'edit', content: 'ok'
    }, { safeAutonomy: true })).rejects.toMatchObject({ code: 'INVALID_GITHUB_BRANCH' });
    await expect(tool.execute({
      operation: 'branch', repository: 'umitalgan061-sudo/retake', branch: BRANCH
    }, { safeAutonomy: true })).rejects.toMatchObject({ code: 'GITHUB_REPO_NOT_ALLOWED' });
    await expect(tool.execute({
      operation: 'pull', repository: REPOSITORY, branch: BRANCH,
      title: 'unsafe', draft: false
    }, { safeAutonomy: true })).rejects.toMatchObject({ code: 'INVALID_GITHUB_ARGUMENTS' });
    expect(writer.issueApproval).not.toHaveBeenCalled();
  });

  it('only accepts a separate Hafize feature branch and its allowlisted repo', async () => {
    const { tool, writer, requestApproval } = fixture();
    for (const branch of ['main', 'feature/unsafe', 'hafize/auto-../escape', 'hafize/auto-bad.lock']) {
      await expect(tool.execute({ operation: 'branch', repository: REPOSITORY, branch }, { requestApproval }))
        .rejects.toMatchObject({ code: 'INVALID_GITHUB_BRANCH' });
    }
    await expect(tool.execute({ operation: 'branch', repository: 'umitalgan061-sudo/retake', branch: BRANCH }, { requestApproval }))
      .rejects.toMatchObject({ code: 'GITHUB_REPO_NOT_ALLOWED' });
    expect(requestApproval).not.toHaveBeenCalled();
    expect(writer.issueApproval).not.toHaveBeenCalled();
  });

  it('refuses model-supplied extra control fields', async () => {
    const { tool, writer, requestApproval } = fixture();
    await expect(tool.execute({ operation: 'pull', repository: REPOSITORY, branch: BRANCH, title: 'Change', draft: false }, { requestApproval }))
      .rejects.toMatchObject({ code: 'INVALID_GITHUB_ARGUMENTS' });
    expect(writer.issueApproval).not.toHaveBeenCalled();
  });

  it('creates a branch from main only AFTER per-action approval', async () => {
    const { tool, writer, requestApproval } = fixture();
    requestApproval.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const input = { operation: 'branch', repository: REPOSITORY, branch: BRANCH };
    await expect(tool.execute(input, { requestApproval }))
      .rejects.toMatchObject({ code: 'GITHUB_WRITE_APPROVAL_REQUIRED' });
    expect(writer.createBranch).not.toHaveBeenCalled();
    await tool.execute(input, { requestApproval });
    const payload = { repository: REPOSITORY, branch: BRANCH, fromRef: 'main' };
    expect(writer.normalizeInput).toHaveBeenCalledWith('branch', payload);
    expect(writer.issueApproval).toHaveBeenCalledWith('branch', payload, true);
    expect(writer.createBranch).toHaveBeenCalledWith('single-use-ticket', payload);
  });

  it('ties an exact file body and expected SHA to a distinct explicit approval', async () => {
    const { tool, writer, requestApproval } = fixture();
    const content = 'export const newValue = 1;\n';
    await tool.execute({
      operation: 'file', repository: REPOSITORY, branch: BRANCH,
      path: 'lib/example.ts', content, message: 'feat: example', existingSha: 'a'.repeat(40)
    }, { requestApproval });
    const approval = requestApproval.mock.calls[0]![0];
    expect(approval.kind).toBe('github.development.file');
    expect(approval.detail).toContain('SHA-256:');
    expect(approval.detail).toContain('lib/example.ts');
    expect(writer.commitFile).toHaveBeenCalledWith('single-use-ticket', expect.objectContaining({
      path: 'lib/example.ts', existingSha: 'a'.repeat(40), content
    }));
  });

  it('opens every agent pull request ready-for-review and targets main', async () => {
    const { tool, writer, requestApproval } = fixture();
    await tool.execute({
      operation: 'pull', repository: REPOSITORY, branch: BRANCH,
      title: 'Safe change', body: 'Tests pending review'
    }, { requestApproval });
    expect(writer.createPullRequest).toHaveBeenCalledWith('single-use-ticket', {
      repository: REPOSITORY, head: BRANCH, base: 'main',
      title: 'Safe change', body: 'Tests pending review', draft: false
    });
  });

  it('does not ask approval or issue tickets when core writer rejects secrets', async () => {
    const { tool, writer, requestApproval } = fixture();
    writer.normalizeInput.mockImplementationOnce(() => { throw Object.assign(new Error('blocked'), { code: 'GITHUB_CONTENT_CREDENTIAL_BLOCKED' }); });
    await expect(tool.execute({
      operation: 'file', repository: REPOSITORY, branch: BRANCH,
      path: '.env', content: 'DUMMY=1', message: 'unsafe'
    }, { requestApproval })).rejects.toMatchObject({ code: 'GITHUB_CONTENT_CREDENTIAL_BLOCKED' });
    expect(requestApproval).not.toHaveBeenCalled();
    expect(writer.issueApproval).not.toHaveBeenCalled();
  });
});

it('restricts optional monorepo development to the Borsa source directory',async()=>{
 const {writer}=fixture();
 const repository='umitalgan061-sudo/hafize-siteler';
 const tool=createGitHubAgentDevelopment({writer:writer as unknown as Writer,allowedRepositories:[repository],sourcePathRestrictions:{[repository]:'borsa-gunlugu/'}});
 for(const path of ['firebase.json','.github/workflows/live.yml','hafize-uyum/index.html','borsa-gunlugu/../firebase.json','borsa-gunlugu/']) {
  await expect(tool.execute({operation:'file',repository,branch:BRANCH,path,content:'ok',message:'edit'},{safeAutonomy:true})).rejects.toMatchObject({code:'GITHUB_REPO_PATH_NOT_ALLOWED'});
 }
 expect(writer.issueApproval).not.toHaveBeenCalled();
 await tool.execute({operation:'file',repository,branch:BRANCH,path:'borsa-gunlugu/src/main.js',content:'// safe',message:'edit'},{safeAutonomy:true});
 expect(writer.commitFile).toHaveBeenCalled();
});

it('allows Borsa frontend and worker only when explicitly configured',async()=>{
 const {writer}=fixture();
 const repository='umitalgan061-sudo/hafize-siteler';
 const tool=createGitHubAgentDevelopment({writer:writer as unknown as Writer,allowedRepositories:[repository],sourcePathRestrictions:{[repository]:['borsa-gunlugu/','borsa-worker/']}});
 for(const path of ['borsa-worker/wrangler.toml','borsa-gunlugu/src/main.js']) await tool.execute({operation:'file',repository,branch:BRANCH,path,content:'safe',message:'edit'},{safeAutonomy:true});
 for(const path of ['.github/workflows/yayin.yml','firebase.json','hafize-worker/src/index.js','borsa-worker/../firebase.json']) await expect(tool.execute({operation:'file',repository,branch:BRANCH,path,content:'safe',message:'edit'},{safeAutonomy:true})).rejects.toMatchObject({code:'GITHUB_REPO_PATH_NOT_ALLOWED'});
});

it('generates a fresh safe branch only for branch creation; no implicit write target',async()=>{
 const {tool,writer}=fixture();
 await tool.execute({operation:'branch',repository:REPOSITORY},{safeAutonomy:true});
 const first=writer.normalizeInput.mock.calls[0]![1] as {branch:string};
 expect(first.branch).toMatch(/^hafize\/auto-[a-f0-9]{32}$/);
 await tool.execute({operation:'branch',repository:REPOSITORY},{safeAutonomy:true});
 expect(writer.normalizeInput.mock.calls[1]![1]).not.toEqual(first);
 await expect(tool.execute({operation:'file',repository:REPOSITORY,path:'public/x.js',content:'ok',message:'edit'},{safeAutonomy:true})).rejects.toMatchObject({code:'INVALID_GITHUB_ARGUMENTS'});
});

it('routes patch through the trusted writer and verifies the commit', async()=>{
 const {tool,writer}=fixture();
 const result=await tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'app.js',existingSha:'a'.repeat(40),find:'old block',replace:'new block',message:'edit'},{safeAutonomy:true});
 expect(writer.prepareFilePatch).toHaveBeenCalledWith(expect.objectContaining({find:'old block',replace:'new block',existingSha:'a'.repeat(40)}));
 expect(writer.commitFile).toHaveBeenCalledWith('single-use-ticket',expect.objectContaining({content:'// complete preserved content'}));
 expect(writer.verifyFileCommit).toHaveBeenCalled();
 expect(result.verified).toBe(true);
 // existingSha is optional now: a patch without it routes to the writer, which
 // resolves the current blob SHA itself (needed for files too large to read).
 await tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'app.js',find:'old block',replace:'new block',message:'edit'},{safeAutonomy:true});
 expect(writer.prepareFilePatch).toHaveBeenLastCalledWith(expect.not.objectContaining({existingSha:expect.anything()}));
 // A malformed existingSha is still rejected.
 await expect(tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'app.js',existingSha:'nothex',find:'old',replace:'new',message:'edit'},{safeAutonomy:true})).rejects.toMatchObject({code:expect.stringMatching(/INVALID/)});
});

it('creates a new file through the real writer without an existing blob SHA',async()=>{
 const writes:Record<string,unknown>[]=[];
 const writer=createGitHubWorkspaceWriter({token:'test-token',allowedRepositories:[REPOSITORY],fetchImpl:async(url,init)=>{
  if(init?.method==='PUT'){writes.push(JSON.parse(String(init.body)));return new Response(JSON.stringify({content:{sha:'b'.repeat(40)},commit:{sha:'c'.repeat(40)}}));}
  if(String(url).includes('/contents/')){
   const bytes=Buffer.from('export const value = 1;\n','utf8');
   const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
   return new Response(JSON.stringify({type:'file',sha,size:bytes.length}));
  }
  return new Response(JSON.stringify({default_branch:'main',ref:'refs/heads/'+BRANCH,object:{sha:'a'.repeat(40)}}));
 }});
 const tool=createGitHubAgentDevelopment({writer,allowedRepositories:[REPOSITORY]});
 await tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'lib/example.ts',content:'export const value = 1;\n',message:'feat: example'},{safeAutonomy:true});
 expect(writes).toHaveLength(1);expect(writes[0]).not.toHaveProperty('sha');
 expect(Buffer.from(String(writes[0]!.content),'base64').toString()).toBe('export const value = 1;\n');
});

it('accepts only harmless known optional placeholders from model tool calls',async()=>{
 const {tool,writer}=fixture();
 await tool.execute({operation:'branch',repository:REPOSITORY,branch:null,path:'',content:null,message:'',existingSha:'',find:null,replace:'',title:null,body:''},{safeAutonomy:true});
 expect(writer.createBranch).toHaveBeenCalledWith('single-use-ticket',expect.objectContaining({branch:expect.stringMatching(/^hafize\/auto-[a-f0-9]{32}$/),fromRef:'main'}));
 await tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'docs/test.md',content:'safe',message:'test',existingSha:null,find:'',replace:'',title:'',body:null},{safeAutonomy:true});
 expect(writer.commitFile).toHaveBeenCalledWith('single-use-ticket',expect.objectContaining({content:'safe',path:'docs/test.md'}));
 for(const extra of [{draft:false},{fromRef:'main'},{force:true},{unknown:null},{path:'docs/unexpected.md'}]){
  await expect(tool.execute({operation:'branch',repository:REPOSITORY,...extra},{safeAutonomy:true})).rejects.toMatchObject({code:'INVALID_GITHUB_ARGUMENTS'});
 }
 await expect(tool.execute({operation:'file',repository:REPOSITORY,branch:null,path:'docs/test.md',content:'safe',message:'test'},{safeAutonomy:true})).rejects.toMatchObject({code:'INVALID_GITHUB_ARGUMENTS'});
});
it('keeps empty replacement meaningful for an explicit patch',async()=>{
 const {tool,writer}=fixture();
 await tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'docs/test.md',existingSha:'a'.repeat(40),find:'remove me',replace:'',content:null,message:'test'},{safeAutonomy:true});
 expect(writer.prepareFilePatch).toHaveBeenCalledWith(expect.objectContaining({find:'remove me',replace:''}));
});

it('recovers a transient read-back failure without sending a second write',async()=>{const {tool,writer}=fixture();writer.verifyFileCommit.mockRejectedValueOnce(new Error('read lost'));const args={operation:'file',repository:REPOSITORY,branch:BRANCH,path:'docs/test.md',content:'safe',message:'test'};await expect(tool.execute(args,{safeAutonomy:true})).resolves.toMatchObject({verified:true});expect(writer.commitFile).toHaveBeenCalledTimes(1);expect(writer.verifyFileCommit).toHaveBeenCalledTimes(2);expect(writer.issueApproval).toHaveBeenCalledTimes(1);});
it('keeps a completed write with failed verification uncertain even for a read-side HTTP 404',async()=>{const {tool,writer}=fixture();writer.verifyFileCommit.mockRejectedValue(Object.assign(new Error('read not found'),{status:404,code:'GITHUB_ENDPOINT_FAILED'}));await expect(tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'docs/test.md',content:'safe',message:'test'},{safeAutonomy:true})).rejects.toMatchObject({code:'GITHUB_COMMIT_VERIFICATION_FAILED',status:502});expect(writer.commitFile).toHaveBeenCalledTimes(1);expect(writer.verifyFileCommit).toHaveBeenCalledTimes(2);});

it('journals the normalized file hash before writing, including prepared patches',async()=>{const {tool,writer}=fixture();const onPreparedFile=vi.fn(()=>{expect(writer.commitFile).not.toHaveBeenCalled();});await tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'docs/test.md',message:'test',find:'old',replace:'new',existingSha:'a'.repeat(40)},{safeAutonomy:true,onPreparedFile});const bytes=Buffer.from('// complete preserved content');expect(onPreparedFile).toHaveBeenCalledWith({repository:REPOSITORY,branch:BRANCH,path:'docs/test.md',expectedBlob:createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')});});

it('journals the actual generated branch before the first mutation',async()=>{const {tool,writer}=fixture();const onPreparedBranch=vi.fn(()=>{expect(writer.createBranch).not.toHaveBeenCalled();});await tool.execute({operation:'branch',repository:REPOSITORY},{safeAutonomy:true,onPreparedBranch});expect(onPreparedBranch).toHaveBeenCalledWith({repository:REPOSITORY,branch:expect.stringMatching(/^hafize\/auto-[a-f0-9]{32}$/)});});

it('normalizes an empty full-content placeholder only for a complete patch',async()=>{
 const {tool,writer}=fixture();
 const input={operation:'file',repository:REPOSITORY,branch:BRANCH,path:'app.js',existingSha:'a'.repeat(40),find:'old block',replace:'new block',content:'',message:'edit'};
 await tool.execute(input,{safeAutonomy:true});
 expect(writer.prepareFilePatch).toHaveBeenCalledWith(expect.objectContaining({find:'old block',replace:'new block'}));
 expect(writer.commitFile).toHaveBeenCalledTimes(1);
 await expect(tool.execute({...input,content:'real other source'},{safeAutonomy:true})).rejects.toBeInstanceOf(GitHubDevelopmentInputError);
 await expect(tool.execute({...input,existingSha:undefined},{safeAutonomy:true})).rejects.toBeInstanceOf(GitHubDevelopmentInputError);
 expect(writer.commitFile).toHaveBeenCalledTimes(1);
});


it('dedicated static site agent uses the existing approval and verified commit path, without touching other projects',async()=>{
 const {writer}=fixture();
 const repository='umitalgan061-sudo/dis-hekimi-muayenehane';
 const tool=createGitHubAgentDevelopment({writer:writer as unknown as Writer,allowedRepositories:[repository,REPOSITORY],staticSiteRepositories:[repository]});
 const args={operation:'file',repository,branch:BRANCH,content:'<h1>Muayenehane</h1>',message:'add site'};
 await expect(tool.execute({...args,path:'public/index.html'},{})).rejects.toMatchObject({code:'GITHUB_WRITE_APPROVAL_REQUIRED'});
 for(const path of ['firebase.json','.github/workflows/deploy.yml','public/../index.html','public/server.ts','public/config/token.json']){
  await expect(tool.execute({...args,path},{safeAutonomy:true})).rejects.toMatchObject({code:'GITHUB_REPO_PATH_NOT_ALLOWED'});
 }
 expect(writer.issueApproval).not.toHaveBeenCalled();
 await expect(tool.execute({...args,path:'public/index.html'},{safeAutonomy:true})).resolves.toMatchObject({verified:true});
 expect(writer.commitFile).toHaveBeenCalledTimes(1);
 await expect(tool.execute({...args,repository:'umitalgan061-sudo/site-unapproved',path:'public/index.html'},{safeAutonomy:true})).rejects.toMatchObject({code:'GITHUB_REPO_NOT_ALLOWED'});
 await expect(tool.execute({...args,repository:REPOSITORY,path:'lib/example.ts',content:'export const value: number = 1;'},{safeAutonomy:true})).resolves.toMatchObject({verified:true});
});

it('accepts mixed null, omitted and empty patch placeholders for complete new-file content',async()=>{
 for(const extra of [{find:null,replace:''},{find:'',replace:null},{find:''},{replace:''},{find:null,replace:null}]){
  const {tool,writer}=fixture();
  await expect(tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'kale-muhafizi-ar/src/engine/GameEngine.js',content:'export class GameEngine {}',message:'create engine',...extra},{safeAutonomy:true})).resolves.toMatchObject({verified:true});
  expect(writer.prepareFilePatch).not.toHaveBeenCalled();
  expect(writer.commitFile).toHaveBeenCalledTimes(1);
 }
});
it('classifies local failures without exposing source or weakening conflicting write-mode checks',async()=>{
 const {tool,writer}=fixture();
 const args={operation:'file',repository:REPOSITORY,branch:BRANCH,path:'app.js',message:'edit'};
 for(const [extra,detailCode] of [[{content:'safe',find:'real old block',replace:'new'},'AMBIGUOUS_WRITE_MODE'],[{find:'old',replace:'new',existingSha:'bad'},'INVALID_PATCH'],[{content:''},'INVALID_CONTENT'],[{content:'safe',force:true},'UNKNOWN_FIELD'],[{content:'safe',message:''},'MISSING_REQUIRED']] as const){
  await expect(tool.execute({...args,...extra},{safeAutonomy:true})).rejects.toMatchObject({code:'INVALID_GITHUB_ARGUMENTS',detailCode});
 }
 expect(writer.issueApproval).not.toHaveBeenCalled();
 expect(writer.commitFile).not.toHaveBeenCalled();
});

it('blocks the observed ARManager await syntax error before approval or commit, including full patch results',async()=>{
 const {tool,writer,requestApproval}=fixture();
 const args={operation:'file',repository:REPOSITORY,branch:BRANCH,path:'kale-muhafizi-ar/src/ar/ARManager.js',message:'update AR'};
 const invalid='export class ARManager { setVideoStream(stream) { await stream.play(); } }';
 await expect(tool.execute({...args,content:invalid},{requestApproval})).rejects.toMatchObject({code:'GITHUB_SOURCE_SYNTAX_INVALID',status:400});
 writer.prepareFilePatch.mockResolvedValueOnce({path:args.path,content:invalid});
 await expect(tool.execute({...args,existingSha:'a'.repeat(40),find:'old',replace:'new'},{safeAutonomy:true})).rejects.toMatchObject({code:'GITHUB_SOURCE_SYNTAX_INVALID',status:400});
 expect(requestApproval).not.toHaveBeenCalled();
 expect(writer.issueApproval).not.toHaveBeenCalled();
 expect(writer.commitFile).not.toHaveBeenCalled();
 await expect(tool.execute({...args,content:'export class ARManager { async setVideoStream(stream) { await stream.play(); } }'},{safeAutonomy:true})).resolves.toMatchObject({verified:true});
 expect(writer.commitFile).toHaveBeenCalledTimes(1);
});

it('does not count identical existing file content as delivery',async()=>{
 const {tool,writer,requestApproval}=fixture();
 const content='export const value = 1;';
 const bytes=Buffer.from(content);
 const existingSha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 await expect(tool.execute({operation:'file',repository:REPOSITORY,branch:BRANCH,path:'src/game.js',message:'edit',content,existingSha},{requestApproval})).rejects.toMatchObject({code:'GITHUB_FILE_UNCHANGED',status:400});
 expect(requestApproval).not.toHaveBeenCalled();expect(writer.issueApproval).not.toHaveBeenCalled();expect(writer.commitFile).not.toHaveBeenCalled();
});

it('permits source-only edits on the exact existing game import branch, not arbitrary branches or protected files',async()=>{
 const game='umitalgan061-sudo/kale-muhafizi-ar';
 const {writer}=fixture();
 const tool=createGitHubAgentDevelopment({writer:writer as unknown as Writer,allowedRepositories:[game,REPOSITORY]});
 const input={operation:'file',repository:game,branch:'import/pr-1151',path:'src/game/EnemyManager.js',existingSha:'a'.repeat(40),message:'Improve animation',content:'export const speed = 1;'};
 await expect(tool.execute(input,{safeAutonomy:true})).resolves.toMatchObject({verified:true});
 for(const bad of [{...input,repository:REPOSITORY},{...input,branch:'import/other'},{...input,branch:'main'},{...input,path:'.github/workflows/quality.yml'}]){
  await expect(tool.execute(bad,{safeAutonomy:true})).rejects.toBeDefined();
 }
 await expect(tool.execute({operation:'branch',repository:game,branch:input.branch},{safeAutonomy:true})).rejects.toMatchObject({code:'INVALID_GITHUB_BRANCH'});
 await expect(tool.execute({operation:'pull',repository:game,branch:input.branch,title:'Duplicate'},{safeAutonomy:true})).rejects.toMatchObject({code:'INVALID_GITHUB_BRANCH'});
 expect(writer.commitFile).toHaveBeenCalledTimes(1);
});
