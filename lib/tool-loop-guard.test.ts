import { describe, expect, it } from 'vitest';
import { createToolLoopGuard } from './tool-loop-guard.ts';

describe('createToolLoopGuard', () => {
  it('allows a call once and blocks an identical retry', () => {
    const guard = createToolLoopGuard();
    expect(guard.shouldRun('fs_read', '{"path":"README.md"}')).toBe(true);
    expect(guard.shouldRun('fs_read', '{"path":"README.md"}')).toBe(false);
  });
  it('does not block a different call', () => {
    const guard = createToolLoopGuard();
    expect(guard.shouldRun('fs_read', '{"path":"README.md"}')).toBe(true);
    expect(guard.shouldRun('fs_read', '{"path":"package.json"}')).toBe(true);
  });
});

describe('long-run duplicate detection', () => {
  it('blocks semantically equal JSON with reordered nested keys and whitespace', () => {
    const guard = createToolLoopGuard();
    expect(guard.shouldRun('github_read_file', '{"repo":"example","options":{"ref":"main","path":"app.ts"}}')).toBe(true);
    expect(guard.shouldRun('github_read_file', '{ "options": { "path":"app.ts", "ref":"main" }, "repo":"example" }')).toBe(false);
  });
  it('preserves array ordering and distinct mutations', () => {
    const guard = createToolLoopGuard();
    expect(guard.shouldRun('tool', '{"items":[1,2]}')).toBe(true);
    expect(guard.shouldRun('tool', '{"items":[2,1]}')).toBe(true);
    expect(guard.shouldRun('tool', '{"items":[1,2]}')).toBe(false);
  });
  it('does not confuse prototype keys or malformed arguments', () => {
    const guard = createToolLoopGuard();
    expect(guard.shouldRun('tool', '{"__proto__":{"x":1}}')).toBe(true);
    expect(guard.shouldRun('tool', '{}')).toBe(true);
    expect(guard.shouldRun('tool', '{"__proto__":{"x":1}}')).toBe(false);
    expect(guard.shouldRun('tool', '{broken')).toBe(true);
    expect(guard.shouldRun('tool', '{broken')).toBe(false);
  });
});

it('permits fresh mutable repository reads after verified changes, not duplicate writes or immutable reads',()=>{const g=createToolLoopGuard(),repository='owner/repo',sha='a'.repeat(40),blob='b'.repeat(40);const read=JSON.stringify({repository,path:'app.js',ref:'hafize/auto-test'}),immutable=JSON.stringify({repository,path:'app.js',ref:sha}),other=JSON.stringify({repository:'owner/other',path:'app.js',ref:'main'}),write=JSON.stringify({repository,operation:'file',path:'app.js'}),inspect=JSON.stringify({repository,action:'pulls'});for(const [n,a] of [['github_read_file',read],['github_read_file',immutable],['github_read_file',other],['github_develop',write],['github_inspect',inspect]])expect(g.shouldRun(n,a)).toBe(true);g.observeGitHubMutation('github_develop',{ok:false,value:{repository,action:'file',verified:true,commitSha:sha,blobSha:blob}});expect(g.shouldRun('github_read_file',read)).toBe(false);g.observeGitHubMutation('github_develop',{ok:true,value:{repository,action:'file',verified:true,commitSha:sha,blobSha:blob}});expect(g.shouldRun('github_read_file',read)).toBe(true);expect(g.shouldRun('github_read_file',read)).toBe(false);expect(g.shouldRun('github_inspect',inspect)).toBe(true);expect(g.shouldRun('github_read_file',immutable)).toBe(false);expect(g.shouldRun('github_read_file',other)).toBe(false);expect(g.shouldRun('github_develop',write)).toBe(false);g.observeGitHubMutation('github_develop',{ok:true,value:{repository,action:'pull',number:2,headSha:sha,existing:true}});expect(g.shouldRun('github_inspect',inspect)).toBe(false);});


describe('mutation receipt replay protection', () => {
  it('normalizes structured arguments without conflating different paths', () => {
    const g = createToolLoopGuard();
    expect(g.shouldRun('github_read_file', {repository:'owner/repo',path:'a.ts'})).toBe(true);
    expect(g.shouldRun('github_read_file', {repository:'owner/repo',path:'b.ts'})).toBe(true);
    expect(g.shouldRun('github_read_file', '{"path":"a.ts","repository":"owner/repo"}')).toBe(false);
  });
  it('allows exactly one refresh per new commit, even with a replayed receipt', () => {
    const g=createToolLoopGuard(),repository='owner/repo',args={repository,path:'app.ts',ref:'main'};
    const receipt={ok:true,value:{repository,action:'file',verified:true,commitSha:'a'.repeat(40),blobSha:'b'.repeat(40)}};
    expect(g.shouldRun('github_read_file',args)).toBe(true);
    g.observeGitHubMutation('github_develop',receipt);
    expect(g.shouldRun('github_read_file',args)).toBe(true);
    g.observeGitHubMutation('github_develop',receipt);
    expect(g.shouldRun('github_read_file',args)).toBe(false);
    g.observeGitHubMutation('github_develop',{...receipt,value:{...receipt.value,commitSha:'c'.repeat(40)}});
    expect(g.shouldRun('github_read_file',args)).toBe(true);
  });
  it('deduplicates pull and open aliases for the same pull request', () => {
    const g=createToolLoopGuard(),repository='owner/repo',args={repository,action:'pulls'};
    const value={repository,number:7,headSha:'a'.repeat(40)};
    expect(g.shouldRun('github_inspect',args)).toBe(true);
    g.observeGitHubMutation('github_develop',{ok:true,value:{...value,action:'pull'}});
    expect(g.shouldRun('github_inspect',args)).toBe(true);
    g.observeGitHubMutation('github_release',{ok:true,value:{...value,action:'open'}});
    expect(g.shouldRun('github_inspect',args)).toBe(false);
  });
});

describe('bounded transient recovery',()=>{
  it('allows exactly one extra read after a trusted transient error',()=>{
    const g=createToolLoopGuard(),a={repository:'owner/repo',path:'app.ts'};
    expect(g.shouldRun('github_read_file',a)).toBe(true);
    const failed={ok:false,error:'GITHUB_READ_FAILED',status:503};
    g.observeOutcome('github_read_file',a,failed);
    expect(g.shouldRun('github_read_file',a)).toBe(true);
    g.observeOutcome('github_read_file',a,failed);
    expect(g.shouldRun('github_read_file',a)).toBe(false);
  });
  it.each([401,403,404,422])('does not reopen reads on permanent HTTP %i',(status)=>{
    const g=createToolLoopGuard(),a={repository:'owner/repo',path:'app.ts'};
    expect(g.shouldRun('github_read_file',a)).toBe(true);
    g.observeOutcome('github_read_file',a,{ok:false,error:'GITHUB_READ_FAILED',status});
    expect(g.shouldRun('github_read_file',a)).toBe(false);
  });
  it('never retries writes, nonexistent calls or successful reads',()=>{
    const g=createToolLoopGuard(),a={repository:'owner/repo',operation:'file',path:'app.ts'};
    const failed={ok:false,error:'GITHUB_READ_FAILED',status:503};
    expect(g.shouldRun('github_develop',a)).toBe(true);
    g.observeOutcome('github_develop',a,failed);
    expect(g.shouldRun('github_develop',a)).toBe(false);
    const query={query:'Ankara'};
    g.observeOutcome('web_search',query,{ok:false,error:'WEB_TIMEOUT'});
    expect(g.shouldRun('web_search',query)).toBe(true);
    g.observeOutcome('web_search',query,{ok:true});
    expect(g.shouldRun('web_search',query)).toBe(false);
  });
  it('refreshes a scoped mutable issue read only after verified repository mutation',()=>{
    const g=createToolLoopGuard(),repository='owner/repo',a={repository,action:'issue',number:12};
    expect(g.shouldRun('github_inspect',a)).toBe(true);
    expect(g.shouldRun('github_inspect',a)).toBe(false);
    g.observeGitHubMutation('github_develop',{ok:true,value:{repository,action:'file',verified:true,commitSha:'a'.repeat(40),blobSha:'b'.repeat(40)}});
    expect(g.shouldRun('github_inspect',a)).toBe(true);
  });
});

describe('scoped write-conflict read recovery',()=>{
 const repository='owner/repo',ref='hafize/auto-game',path='src/ar/ARManager.js';
 const read={repository,ref,path},write={repository,branch:ref,path,operation:'file',content:'source'};
 it.each([{error:'GITHUB_PATCH_ANCHOR_NOT_UNIQUE',status:409},{error:'GITHUB_HEAD_MOVED',status:409},{error:'GITHUB_WRITE_FAILED',status:422}])('allows one exact target reread after $error, never a replay',failure=>{
   const g=createToolLoopGuard();
   const otherReads=[{...read,path:'src/main.js'},{...read,ref:'main'},{...read,ref:'a'.repeat(40)},{...read,repository:'owner/other'}];
   for(const args of [read,...otherReads])expect(g.shouldRun('github_read_file',args)).toBe(true);
   expect(g.shouldRun('github_develop',write)).toBe(true);
   g.observeOutcome('github_develop',write,{ok:false,...failure});
   expect(g.shouldRun('github_read_file',read)).toBe(true);
   expect(g.shouldRun('github_read_file',read)).toBe(false);
   for(const args of otherReads)expect(g.shouldRun('github_read_file',args)).toBe(false);
   expect(g.shouldRun('github_develop',write)).toBe(false);
   const changed={...write,content:'different source'};
   expect(g.shouldRun('github_develop',changed)).toBe(true);
   g.observeOutcome('github_develop',changed,{ok:false,...failure});
   expect(g.shouldRun('github_read_file',read)).toBe(false);
 });
 it.each([403,404,500,502])('does not grant a read refresh on HTTP %i',status=>{
   const g=createToolLoopGuard();g.shouldRun('github_read_file',read);g.shouldRun('github_develop',write);
   g.observeOutcome('github_develop',write,{ok:false,error:'GITHUB_WRITE_FAILED',status});
   expect(g.shouldRun('github_read_file',read)).toBe(false);
 });
});
