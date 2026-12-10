import {describe,it,expect,vi} from 'vitest';
import {createGitHubAgentRelease,releasePathAllowed,releaseAuthorizationForRequest,parseExplicitMergeCommand,parseExplicitReleaseCommand} from './github-agent-release.ts';
import type {createGitHubWorkspaceWriter} from './github-workspace-write.ts';
const repo='umitalgan061-sudo/hafize-siteler',sha='a'.repeat(40),base='b'.repeat(40);
function fixture(opts:{failed?:boolean;path?:string;draft?:boolean;mainFailed?:boolean;incomplete?:boolean;alreadyMerged?:boolean;lostMergeResponse?:boolean;wrongMergedHead?:boolean}={}){
 let mergedState=opts.alreadyMerged===true;
 let draftState=opts.draft===true;
 let mergeableReads=0;
 const writer={configured:()=>true} as unknown as ReturnType<typeof createGitHubWorkspaceWriter>;
 const fetchImpl=vi.fn(async(u:URL|string,init?:RequestInit)=>{
  const p=new URL(String(u)).pathname;
  const json=(v:unknown)=>new Response(JSON.stringify(v));
  if(p.endsWith('/merge')){mergedState=true;if(opts.lostMergeResponse)throw Error('connection lost');return json({merged:true,sha:'c'.repeat(40)});}
  if(p.endsWith('/pulls/3')){const computing=opts.mergeableComputing&&init?.method!=='PUT'&&mergeableReads++<2;return json({number:3,node_id:'PR_node',state:mergedState?'closed':'open',draft:draftState,merged:mergedState,merge_commit_sha:mergedState?'c'.repeat(40):null,mergeable:computing?null:true,mergeable_state:computing?'unknown':'clean',changed_files:1,head:{ref:'hafize/auto-borsa',sha:mergedState&&opts.wrongMergedHead?'d'.repeat(40):sha,repo:{full_name:repo}},base:{ref:'main',sha:base,repo:{full_name:repo}}});}
  if(p.endsWith('/heads/main'))return json({object:{sha:base}});
  if(p.endsWith('/files'))return json([{filename:opts.path??'borsa-worker/src/market.js',status:'modified'}]);
  if(p.endsWith('/actions/runs')){const head=new URL(String(u)).searchParams.get('head_sha');return json({total_count:opts.incomplete?2:1,workflow_runs:[{id:42,head_sha:head,head_branch:head===base?'main':'hafize/auto-borsa',path:'.github/workflows/borsa-worker-live.yml',status:'completed',conclusion:opts.failed?'failure':'success'}]});}
  if(p.endsWith('/runs/42/jobs'))return json({total_count:1,jobs:[{name:'test',head_sha:base,status:'completed',conclusion:opts.mainFailed?'failure':'success'}]});
  if(p.endsWith('/dispatches')){expect(JSON.parse(String(init?.body))).toEqual({ref:'main',inputs:{expected_sha:base}});return new Response(null,{status:204});}
  throw Error('unexpected '+p);
 }) as unknown as typeof fetch;
 const release=createGitHubAgentRelease({writer,allowedRepositories:[repo],fetchImpl});
 const authorization={repositories:[repo],actions:['open','merge','publish']};
 return {release,fetchImpl,authorization};
}
describe('bounded GitHub release',()=>{
 it('requires authenticated owner and scoped standing authorization; does not claim publish on merge',async()=>{
  const {release,fetchImpl,authorization}=fixture();
  const args={action:'merge',repository:repo,number:3,sha};
  await expect(release.execute(args,{ownerAuthorized:false,authorization})).rejects.toMatchObject({code:'RELEASE_NOT_AUTHORIZED_FOR_TASK'});
  expect(fetchImpl).not.toHaveBeenCalled();
  await expect(release.execute(args,{ownerAuthorized:true,authorization})).resolves.toMatchObject({merged:true,published:false,mergeCommitSha:'c'.repeat(40)});
  expect(fetchImpl).toHaveBeenCalled();
 });
 it('blocks failed CI and cross-project paths before mutation',async()=>{
  // A draft is no longer blocked outright: it is promoted to ready then held
  // to the same gate (see the draft-promotion test). A red draft still fails.
  for(const [opts,code] of [[{failed:true},'RELEASE_CI_NOT_GREEN'],[{path:'hafize-worker/src/index.js'},'RELEASE_PATH_NOT_ALLOWED']] as const){
   const {release,authorization}=fixture(opts);
   await expect(release.execute({action:'merge',repository:repo,number:3,sha},{ownerAuthorized:true,authorization})).rejects.toMatchObject({code});
   expect(authorization.repositories).toEqual([repo]);
  }
 });
 it('dispatches only known target at exact current main under standing authorization',async()=>{
  const {release,authorization}=fixture();
  await expect(release.execute({action:'publish',repository:repo,sha:base,target:'cloudflare'},{ownerAuthorized:true,authorization})).resolves.toMatchObject({dispatchAccepted:true,published:false});
  await expect(release.execute({action:'publish',repository:repo,sha,target:'cloudflare'},{ownerAuthorized:true,authorization})).rejects.toMatchObject({code:'RELEASE_BASE_MOVED'});
  expect(releasePathAllowed(repo,'.github/workflows/yayin.yml')).toBe(false);
  expect(releasePathAllowed(repo,'borsa-worker/src/auth.js')).toBe(false);
 });
});

it('lets the retake repo be developed and merged (not published) with source-only paths',()=>{
 const retake='umitalgan061-sudo/retake';
 expect(releaseAuthorizationForRequest('Retake projesini geliştir ve merge et',true)).toEqual({repositories:[retake],actions:['open','merge']});
 // Deploy stays on the hafize-side workflow, so no publish action is granted.
 expect(releaseAuthorizationForRequest('Retake projesini geliştir, merge et ve canlıya al',true)?.actions).toEqual(['open','merge']);
 for(const path of ['worker/index.js','app.js','index.html','styles.css','src/face/pipeline.ts','assets/ui/panel.css'])expect(releasePathAllowed(retake,path)).toBe(true);
 for(const path of ['functions/api.js','ios/App.swift','firebase.json','package.json','.github/workflows/web-quality.yml','worker/.env','src/token.ts','models/weights.bin'])expect(releasePathAllowed(retake,path)).toBe(false);
});

it('allows etkinlik and hafize-uyum site source, still blocks their configs and secrets',()=>{
 // Cataloged hafize-siteler sites opened for autonomous development.
 for(const path of ['etkinlik/index.html','hafize-uyum/index.html','hafize-uyum/src/app.ts','hafize-uyum/src/ui/panel.css','hafize-uyum/public/boot.js','etkinlik/assets/logo.svg'])expect(releasePathAllowed(repo,path)).toBe(true);
 // Configs, manifests, workflows, secrets and uncataloged dirs stay out.
 for(const path of ['etkinlik/package.json','hafize-uyum/vite.config.js','hafize-uyum/package.json','hafize-uyum/.env','etkinlik/firebase.json','hafize-hafif/index.html','weight-space/public/app.js','hafize-uyum/src/token.ts','.github/workflows/yayin.yml'])expect(releasePathAllowed(repo,path)).toBe(false);
});

it('limits no-prompt releases to explicit user requests and the correct project',()=>{
 expect(releaseAuthorizationForRequest('Borsa Günlüğü hatasını çöz, merge et ve canlıya al',true)).toEqual({repositories:[repo],actions:['open','merge','publish']});
 expect(releaseAuthorizationForRequest('Borsa Günlüğü sitesini incele',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Borsa Günlüğü merge et ve canlıya al',false)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Borsa Günlüğü merge etme',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Borsa Günlüğü ve Retake merge et',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Hafize-ua.web.app canlıya al',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest("Hafize'yi geliştir ve merge et",true)?.actions).toEqual(['open','merge']);
 // Cataloged hafize-siteler sites (etkinlik, hafize-uyum) now authorize on the same repo.
 expect(releaseAuthorizationForRequest('Etkinlik Günlüğü sitesini düzelt, merge et ve canlıya al',true)).toEqual({repositories:[repo],actions:['open','merge','publish']});
 expect(releaseAuthorizationForRequest('Hafize uyum sitesini geliştir ve merge et',true)).toEqual({repositories:[repo],actions:['open','merge']});
 expect(releaseAuthorizationForRequest('Etkinlik Günlüğü sitesini incele',true)).toBeUndefined();
});
it('rejects an unrelated repository even in an authenticated session',async()=>{
 const {release,fetchImpl}=fixture();
 await expect(release.execute({action:'merge',repository:repo,number:3,sha},{ownerAuthorized:true,authorization:{repositories:['umitalgan061-sudo/hafize'],actions:['merge']}})).rejects.toMatchObject({code:'RELEASE_NOT_AUTHORIZED_FOR_TASK'});
 expect(fetchImpl).not.toHaveBeenCalled();
});

it('blocks publish if exact main tests are missing or failed',async()=>{
 for(const opts of [{mainFailed:true},{incomplete:true}]){
  const {release,authorization,fetchImpl}=fixture(opts);
  await expect(release.execute({action:'publish',repository:repo,sha:base,target:'cloudflare'},{ownerAuthorized:true,authorization})).rejects.toBeDefined();
  expect((fetchImpl as any).mock.calls.some(([url]:[URL])=>url.pathname.endsWith('/dispatches'))).toBe(false);
 }
});
it('only explicit rollback requests grant the scoped rollback branch action',()=>{
 expect(releaseAuthorizationForRequest('Borsa Günlüğü son sürümü geri al',true)?.actions).toContain('rollback_pr');
 expect(releaseAuthorizationForRequest('Borsa Günlüğü geri alma',true)).toBeUndefined();
 expect(releasePathAllowed(repo,'borsa-worker/wrangler.toml')).toBe(false);
});
it('generalizes release autonomy to every cataloged owner project, merge-only, source-scoped',()=>{
 // Projects beyond the original four now authorize on their own repository.
 expect(releaseAuthorizationForRequest('Westeros haritasını geliştir ve merge et',true)).toEqual({repositories:['umitalgan061-sudo/aapw'],actions:['open','merge']});
 expect(releaseAuthorizationForRequest('Ankara 3D projesini geliştir ve merge et',true)).toEqual({repositories:['umitalgan061-sudo/hafize-anakara-3d'],actions:['open','merge']});
 // Explicit "canlıya al" does not add publish for a generic project: its own
 // push-to-main workflow deploys, so merge is the deploy (no Firebase/Render dispatch).
 expect(releaseAuthorizationForRequest('Tavan arası projesini geliştir, merge et ve canlıya al',true)).toEqual({repositories:['umitalgan061-sudo/umit-tavan-arasi'],actions:['open','merge']});
 // Generic source scope: a project's own code is in; CI, deps, deploy config and secrets are out.
 const r='umitalgan061-sudo/aapw';
 for(const p of ['index.html','styles.css','app.js','src/map/render.ts','assets/ui/panel.css','manifest.webmanifest'])expect(releasePathAllowed(r,p)).toBe(true);
 for(const p of ['.github/workflows/ci.yml','package.json','package-lock.json','firebase.json','.firebaserc','vite.config.js','tsconfig.json','src/secret-token.ts','worker/.env','models/weights.bin'])expect(releasePathAllowed(r,p)).toBe(false);
 // Ambiguous, read-only, or unauthorized requests are still refused.
 expect(releaseAuthorizationForRequest('Westeros haritasını incele',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Westeros ve Ankara 3D merge et',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Westeros haritasını geliştir ve merge et',false)).toBeUndefined();
});
it('never merges a generic owner project unverified: no CI run is blocked, a green run merges',async()=>{
 const gRepo='umitalgan061-sudo/aapw',gBase='b'.repeat(40),gSha='a'.repeat(40);
 const make=(runs:Record<string,unknown>[])=>{
  let merged=false;
  const writer={configured:()=>true} as unknown as ReturnType<typeof createGitHubWorkspaceWriter>;
  const fetchImpl=vi.fn(async(u:URL|string)=>{
   const p=new URL(String(u)).pathname;const json=(v:unknown)=>new Response(JSON.stringify(v));
   if(p.endsWith('/merge')){merged=true;return json({merged:true,sha:'c'.repeat(40)});}
   if(p.endsWith('/pulls/7'))return json({number:7,state:merged?'closed':'open',draft:false,merged,merge_commit_sha:merged?'c'.repeat(40):null,mergeable:true,mergeable_state:'clean',changed_files:1,head:{ref:'hafize/auto-x',sha:gSha,repo:{full_name:gRepo}},base:{ref:'main',sha:gBase,repo:{full_name:gRepo}}});
   if(p.endsWith('/heads/main'))return json({object:{sha:gBase}});
   if(p.endsWith('/files'))return json([{filename:'index.html',status:'modified'}]);
   if(p.endsWith('/actions/runs')){const head=new URL(String(u)).searchParams.get('head_sha');return json({total_count:runs.length,workflow_runs:runs.map(r=>({...r,head_sha:head}))});}
   throw Error('unexpected '+p);
  }) as unknown as typeof fetch;
  const release=createGitHubAgentRelease({writer,allowedRepositories:[gRepo],fetchImpl});
  return {release,authorization:{repositories:[gRepo],actions:['open','merge']}};
 };
 // No CI run for the head SHA → nothing verified it → merge refused.
 const empty=make([]);
 await expect(empty.release.execute({action:'merge',repository:gRepo,number:7,sha:gSha},{ownerAuthorized:true,authorization:empty.authorization})).rejects.toMatchObject({code:'RELEASE_CI_NOT_GREEN'});
 // One completed, successful run for the head SHA → verified → merges.
 const green=make([{id:9,head_branch:'hafize/auto-x',path:'.github/workflows/ci.yml',status:'completed',conclusion:'success'}]);
 await expect(green.release.execute({action:'merge',repository:gRepo,number:7,sha:gSha},{ownerAuthorized:true,authorization:green.authorization})).resolves.toMatchObject({merged:true,published:false});
 // A still-running (not completed) CI → not yet verified → refused.
 const pending=make([{id:9,head_branch:'hafize/auto-x',path:'.github/workflows/ci.yml',status:'in_progress',conclusion:null}]);
 await expect(pending.release.execute({action:'merge',repository:gRepo,number:7,sha:gSha},{ownerAuthorized:true,authorization:pending.authorization})).rejects.toMatchObject({code:'RELEASE_CI_NOT_GREEN'});
});
it('restores only allowed modified files to a separate branch, never merges or deploys',async()=>{
 const parent='d'.repeat(40),blob='e'.repeat(40),path='borsa-worker/src/market.js';
 const normalizeInput=vi.fn((_kind:string,payload:unknown)=>payload),createBranch=vi.fn(async()=>({branch:'new'})),commitFile=vi.fn(async()=>({commitSha:'f'.repeat(40)})),createPullRequest=vi.fn(async()=>({number:9}));
 const writer={configured:()=>true,normalizeInput,issueApproval:()=>({ticket:'bound'}),createBranch,commitFile,createPullRequest} as unknown as ReturnType<typeof createGitHubWorkspaceWriter>;
 const fetchImpl=vi.fn(async(url:URL|string)=>{
  const p=new URL(String(url)).pathname;
  if(p.endsWith('/heads/main'))return Response.json({object:{sha:base}});
  if(p.endsWith('/commits/'+base))return Response.json({sha:base,parents:[{sha:parent}],files:[{filename:path,sha:blob,status:'modified'}]});
  if(p.includes('/compare/'))return Response.json({total_commits:1,files:[{filename:path,sha:blob,status:'modified'}]});
  if(p.includes('/contents/'))return Response.json({type:'file',encoding:'base64',content:Buffer.from('old content').toString('base64'),size:11});
  throw Error('unexpected');
 }) as unknown as typeof fetch;
 const release=createGitHubAgentRelease({writer,allowedRepositories:[repo],fetchImpl});
 const args={action:'rollback_pr',repository:repo,sha:base};
 const authorization={repositories:[repo],actions:['rollback_pr']};
 await expect(release.execute(args,{ownerAuthorized:true,authorization})).resolves.toMatchObject({restoresParent:parent,merged:false,published:false,pull:{number:9}});
 expect(createBranch).toHaveBeenCalledTimes(1);expect(commitFile).toHaveBeenCalledTimes(1);expect(createPullRequest).toHaveBeenCalledTimes(1);
 expect(normalizeInput).toHaveBeenCalledWith('file',expect.objectContaining({path,content:'old content',existingSha:blob}));
});

it('authorizes only PR creation when a merge or publication is explicitly prohibited',()=>{
 const hafize='umitalgan061-sudo/hafize';
 expect(releaseAuthorizationForRequest(hafize+' incelemeye hazır gerçek PR oluştur. Şimdilik birleştirme veya canlı yayın yapma.',true)).toEqual({repositories:[hafize],actions:['open']});
 expect(releaseAuthorizationForRequest(hafize+' PR aç. Merge etme.',true)?.actions).toEqual(['open']);
 expect(releaseAuthorizationForRequest(hafize+' PR oluştur. Yeni PR açma.',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest(hafize+' PR açma veya birleştirme yapma.',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest(hafize+' PR oluştur, sadece incele.',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest(hafize+' PR oluştur',false)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Hafize-ua.web.app PR oluştur',true)).toBeUndefined();
});

it('distinguishes affirmative merge instructions from a separate prohibition',()=>{
 const r='umitalgan061-sudo/hafize';
 const message=r+' deposundaki PR #1051\'i merge et. Gerekli güncel kontrolleri yaparak birleştirme işlemini gerçekleştir.';
 expect(releaseAuthorizationForRequest(message,true)?.actions).toEqual(['open','merge']);
 expect(releaseAuthorizationForRequest(message+' Birleştirme yapma.',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest(message,false)).toBeUndefined();
});
it('parses only a single exact user-authored structured merge command',()=>{
 const r='umitalgan061-sudo/hafize';
 const args={action:'merge',repository:r,number:1051,sha};
 const command='github_release aracını şu parametrelerle çalıştır:\n\n';
 expect(parseExplicitMergeCommand(r+' PR #1051 merge et.\n'+command+JSON.stringify(args))).toEqual(args);
 expect(parseExplicitMergeCommand(JSON.stringify(args))).toBeNull();
 expect(parseExplicitMergeCommand(command+JSON.stringify({...args,extra:true}))).toBeNull();
 expect(parseExplicitMergeCommand(command+JSON.stringify({...args,sha:'main'}))).toBeNull();
 expect(parseExplicitMergeCommand(command+JSON.stringify({...args,repository:'other/repo'}))).toBeNull();
 expect(parseExplicitMergeCommand(command+JSON.stringify({...args,action:'publish'}))).toBeNull();
 expect(parseExplicitMergeCommand(command+JSON.stringify(args)+'\n'+command+JSON.stringify(args))).toBeNull();
});

it('reconciles exact already merged PRs without repeating the write',async()=>{
 const args={action:'merge',repository:repo,number:3,sha};
 const {release,fetchImpl,authorization}=fixture({alreadyMerged:true});
 await expect(release.execute(args,{ownerAuthorized:true,authorization})).resolves.toMatchObject({existing:true,merged:true,mergeCommitSha:'c'.repeat(40),published:false});
 expect((fetchImpl as any).mock.calls.filter(([url]:[URL])=>url.pathname.endsWith('/merge'))).toHaveLength(0);
 const wrong=fixture({alreadyMerged:true,wrongMergedHead:true});
 await expect(wrong.release.execute(args,{ownerAuthorized:true,authorization:wrong.authorization})).rejects.toMatchObject({code:'RELEASE_MERGED_PR_MISMATCH'});
});
it('recovers a lost merge response by a read, never a second merge request',async()=>{
 const {release,fetchImpl,authorization}=fixture({lostMergeResponse:true});
 await expect(release.execute({action:'merge',repository:repo,number:3,sha},{ownerAuthorized:true,authorization})).resolves.toMatchObject({existing:true,reconciled:true,merged:true,mergeCommitSha:'c'.repeat(40)});
 expect((fetchImpl as any).mock.calls.filter(([url]:[URL])=>url.pathname.endsWith('/merge'))).toHaveLength(1);
});

describe('canonical Render publication',()=>{
 const hafize='umitalgan061-sudo/hafize';
 const authorization={repositories:[hafize],actions:['publish']};
 const writer={configured:()=>true} as unknown as ReturnType<typeof createGitHubWorkspaceWriter>;
 function renderFixture({live=false,hook='',failed=false,moved=false,busy=false}:{live?:boolean;hook?:string;failed?:boolean;moved?:boolean;busy?:boolean}={}){
  const fetchImpl=vi.fn(async(u:URL|string)=>{
   const url=new URL(String(u));
   if(url.pathname.endsWith('/heads/main'))return Response.json({object:{sha:moved?sha:base}});
   if(url.pathname.endsWith('/actions/runs'))return Response.json({total_count:1,workflow_runs:[{head_sha:base,head_branch:'main',path:'.github/workflows/quality.yml',status:'completed',conclusion:failed?'failure':'success'}]});
   if(url.pathname.endsWith('/actions/workflows/hafize-render-release.yml/dispatches'))return new Response(null,{status:204});
   throw Error('Unexpected GitHub call');
  }) as unknown as typeof fetch;
  const renderFetch=vi.fn(async(u:URL|string)=>{
   const url=new URL(String(u));
   if(url.hostname==='hafize-free.onrender.com')return Response.json(url.pathname==='/release.json'?{commit:live?base:sha}:{revision:live?base:sha,status:'ok'});
   if(url.hostname==='api.render.com')return Response.json({deploy:{id:'dep-fixture123456'}});
   throw Error('unexpected origin');
  }) as unknown as typeof fetch;
  return {release:createGitHubAgentRelease({writer,allowedRepositories:[hafize],fetchImpl,renderHook:hook,renderFetch,otherActiveTasks:()=>busy}),renderFetch,fetchImpl};
 }
 const args={action:'publish',repository:hafize,sha:base,target:'render'};
 it('verifies an already live exact revision without a secret or redeploy',async()=>{
  const f=renderFixture({live:true});
  await expect(f.release.execute(args,{ownerAuthorized:true,authorization})).resolves.toMatchObject({target:'render',published:true,existing:true});
  expect(f.renderFetch).toHaveBeenCalledTimes(2);
 });
 it('requires a service-specific configured hook and exact main with passed CI',async()=>{
  for(const [options,code] of [[{hook:'https://example.org/deploy/key'},'RENDER_DEPLOY_HOOK_INVALID'],[{hook:'https://api.render.com/deploy/srv-other?key=test'},'RENDER_DEPLOY_HOOK_INVALID'],[{failed:true},'RELEASE_MAIN_TESTS_NOT_GREEN'],[{moved:true},'RELEASE_BASE_MOVED'],[{busy:true},'RENDER_ACTIVE_TASKS']] as const){
   const f=renderFixture(options);
   await expect(f.release.execute(args,{ownerAuthorized:true,authorization})).rejects.toMatchObject({code});
   expect((f.renderFetch as any).mock.calls.every(([url]:[URL|string])=>new URL(String(url)).hostname==='hafize-free.onrender.com')).toBe(true);
  }
 });
 it('waits for GitHub to finish computing mergeable before judging the PR',async()=>{
  const f=fixture({mergeableComputing:true});
  await expect(f.release.execute({action:'merge',repository:repo,number:3,sha},{ownerAuthorized:true,authorization:f.authorization})).resolves.toMatchObject({merged:true});
  const reads=(f.fetchImpl as any).mock.calls.filter(([u,i]:[URL,RequestInit])=>String(u).endsWith('/pulls/3')&&i?.method!=='PUT').length;
  expect(reads).toBeGreaterThan(2);
 });
 it('rejects a draft PR cleanly (no GraphQL; token is REST-scoped)',async()=>{
  const f=fixture({draft:true});
  await expect(f.release.execute({action:'merge',repository:repo,number:3,sha},{ownerAuthorized:true,authorization:f.authorization})).rejects.toMatchObject({code:'RELEASE_PR_IS_DRAFT'});
  expect((f.fetchImpl as any).mock.calls.some(([u]:[URL])=>String(u).endsWith('/graphql'))).toBe(false);
 });
 it('without a server hook, dispatches the gated release workflow instead of stopping',async()=>{
  const f=renderFixture();
  await expect(f.release.execute(args,{ownerAuthorized:true,authorization})).resolves.toMatchObject({target:'render',workflow:'hafize-render-release.yml',dispatchAccepted:true,published:false,requestedSha:base});
  const dispatch=(f.fetchImpl as any).mock.calls.find(([u]:[URL|string])=>String(u).endsWith('/dispatches'));
  expect(JSON.parse(dispatch[1].body)).toEqual({ref:'main',inputs:{force:true}});
  expect((f.renderFetch as any).mock.calls.every(([url]:[URL|string])=>new URL(String(url)).hostname==='hafize-free.onrender.com')).toBe(true);
 });
 it('resolves a short SHA only when it names the current main head',async()=>{
  await expect(renderFixture().release.execute({...args,sha:base.slice(0,7)},{ownerAuthorized:true,authorization})).resolves.toMatchObject({requestedSha:base});
  await expect(renderFixture().release.execute({...args,sha:'0123456'},{ownerAuthorized:true,authorization})).rejects.toMatchObject({code:'RELEASE_EXACT_SHA_REQUIRED'});
 });
 it('dispatches only the exact approved main SHA and never discloses the hook',async()=>{
  const f=renderFixture({hook:'https://api.render.com/deploy/srv-dc1valbl550s73flt7rg?key=fixture-only'});
  await expect(f.release.execute(args,{ownerAuthorized:true,authorization})).rejects.toMatchObject({code:'RENDER_DEPLOYMENT_PENDING'});
  expect((f.renderFetch as any).mock.calls.every(([url]:[URL|string])=>new URL(String(url)).hostname==='hafize-free.onrender.com')).toBe(true);
  (f.renderFetch as any).mockClear();
  const result=await f.release.execute(args,{ownerAuthorized:true,authorization,reserveRender:()=>true});
  expect(result).toMatchObject({target:'render',dispatchAccepted:true,published:false,deployId:'dep-fixture123456'});
  expect(JSON.stringify(result)).not.toContain('fixture-only');
  const calls=(f.renderFetch as any).mock.calls;
  expect(new URL(String(calls[2][0])).searchParams.get('ref')).toBe(base);
  expect(calls[2][1]).toMatchObject({method:'POST',redirect:'error'});
 });
});

it('parses only exact standalone Render release commands',()=>{const repo='umitalgan061-sudo/hafize',sha='a'.repeat(40),request=repo+' deposunu canlıya al.\n\ngithub_release aracını şu parametrelerle çalıştır:\n\n'+JSON.stringify({action:'publish',repository:repo,sha,target:'render'});expect(parseExplicitReleaseCommand(request)).toEqual({action:'publish',repository:repo,sha,target:'render'});expect(parseExplicitReleaseCommand(request+'\nYalnızca incele.')).toBeNull();});

it('defaults Hafize publication authority to Render and requires explicit Firebase alias intent',()=>{expect(releaseAuthorizationForRequest('Hafize deposunu canlıya al',true)?.hafizePublishTarget).toBe('render');expect(releaseAuthorizationForRequest('Hafize Firebase yönlendirme ayarını canlıya al',true)?.hafizePublishTarget).toBe('firebase');});

it('enforces the trusted named branch for merge and already-merged reconciliation',async()=>{
 for(const alreadyMerged of [false,true]){
  const {release,authorization,fetchImpl}=fixture({alreadyMerged});
  await expect(release.execute({action:'merge',repository:repo,number:3,sha},{ownerAuthorized:true,authorization,expectedBranch:'hafize/auto-other'})).rejects.toMatchObject({code:'RELEASE_BRANCH_MISMATCH'});
  expect(vi.mocked(fetchImpl).mock.calls.some(([,init])=>init?.method==='PUT')).toBe(false);
 }
 const {release,authorization}=fixture();
 await expect(release.execute({action:'merge',repository:repo,number:3,sha,branch:null,body:'',target:null},{ownerAuthorized:true,authorization,expectedBranch:'hafize/auto-borsa'})).resolves.toMatchObject({merged:true});
});
it('rejects meaningful extra release arguments and never creates a duplicate existing draft',async()=>{
 const normalizeInput=vi.fn((_kind:string,input:unknown)=>input);
 const createPullRequest=vi.fn(async()=>({action:'pull',repository:repo,number:3,draft:true,existing:true}));
 const writer={configured:()=>true,normalizeInput,issueApproval:()=>({ticket:'bound'}),createPullRequest} as unknown as ReturnType<typeof createGitHubWorkspaceWriter>;
 const fetchImpl=vi.fn() as unknown as typeof fetch;
 const release=createGitHubAgentRelease({writer,allowedRepositories:[repo],fetchImpl});
 const authorization={repositories:[repo],actions:['open','merge']};
 const args={action:'open',repository:repo,branch:'hafize/auto-borsa',title:'Scoped change',body:''};
 await expect(release.execute({...args,sha:null,number:'',target:null},{ownerAuthorized:true,authorization,expectedBranch:'hafize/auto-borsa'})).resolves.toMatchObject({number:3,draft:true,existing:true,readyForReviewRequired:true});
 expect(normalizeInput).toHaveBeenCalledWith('pull',expect.objectContaining({draft:false,head:args.branch}));
 for(const invalid of [{...args,sha},{...args,url:null},{...args,branch:'hafize/auto-other'}]){
  await expect(release.execute(invalid,{ownerAuthorized:true,authorization,expectedBranch:'hafize/auto-borsa'})).rejects.toBeDefined();
 }
 expect(createPullRequest).toHaveBeenCalledTimes(1);
});

it('scopes game releases to the independent game repository, never an implicit hosting deployment',()=>{
 const game='umitalgan061-sudo/kale-muhafizi-ar';
 expect(releaseAuthorizationForRequest('Kale Muhafızı AR geliştir merge et',true)).toEqual({repositories:[game],actions:['open','merge']});
 expect(releaseAuthorizationForRequest('Kale Muhafızı AR canlıya al',true)).toEqual({repositories:[game],actions:['open','merge']});
 expect(releaseAuthorizationForRequest('Kale Muhafızı AR merge etme',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Kale Muhafızı AR ve Borsa Günlüğü merge et',true)).toBeUndefined();
 for(const path of ['src/game/EnemyManager.js','src/engine/gameplay.test.js','index.html','package.json','vite.config.js','scripts/browser-smoke.mjs','README.md'])expect(releasePathAllowed(game,path)).toBe(true);
 for(const path of ['.github/workflows/quality.yml','src/secrets.js','certs/server.pem','src/../index.html','src/.env','.npmrc'])expect(releasePathAllowed(game,path)).toBe(false);
});

it('opens PRs from any hafize/ branch but never from other namespaces',async()=>{
 const {BRANCH_PATTERN_FOR_TEST}=await import('./github-agent-release.ts').then(m=>({BRANCH_PATTERN_FOR_TEST:(m as any).RELEASE_BRANCH}));
 expect(BRANCH_PATTERN_FOR_TEST.test('hafize/publish-via-workflow')).toBe(true);
 expect(BRANCH_PATTERN_FOR_TEST.test('hafize/auto-abc')).toBe(true);
 for(const b of ['main','feature/x','hafize/','hafize/Upper','other/hafize-x'])expect(BRANCH_PATTERN_FOR_TEST.test(b)).toBe(false);
});

it('merges from the PR head when given a short sha or none, and rejects a wrong prefix',async()=>{
 const short=sha.slice(0,8);
 const a=fixture();
 await expect(a.release.execute({action:'merge',repository:repo,number:3,sha:short},{ownerAuthorized:true,authorization:a.authorization})).resolves.toMatchObject({merged:true,headSha:sha});
 const b=fixture();
 await expect(b.release.execute({action:'merge',repository:repo,number:3},{ownerAuthorized:true,authorization:b.authorization})).resolves.toMatchObject({merged:true,headSha:sha});
 expect((b.fetchImpl as any).mock.calls.filter(([u]:[URL])=>new URL(String(u)).pathname.endsWith('/merge'))).toHaveLength(1);
 const c=fixture();
 await expect(c.release.execute({action:'merge',repository:repo,number:3,sha:'deadbee'},{ownerAuthorized:true,authorization:c.authorization})).rejects.toMatchObject({code:'RELEASE_EXACT_SHA_REQUIRED'});
});

it('recognizes inflected Turkish release intent without granting a Retake direct publish or overriding negation',()=>{
 const task='Retake uygulamasını ve projesini en kapsamlı şekilde geliştirmeni merge etmeni ve canlıya almanı istiyorum';
 expect(releaseAuthorizationForRequest(task,true)).toEqual({repositories:['umitalgan061-sudo/retake'],actions:['open','merge']});
 expect(releaseAuthorizationForRequest(task,false)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Retake projesini geliştir, merge etmeni istemiyorum',true)).toBeUndefined();
 expect(releaseAuthorizationForRequest('Retake projesini geliştir, canlıya almanı istemiyorum',true)).toBeUndefined();
});

it('recognizes the exact short Retake command but never treats it as a direct publish grant',()=>{
 expect(releaseAuthorizationForRequest("Retake'i kapsamlı geliştir, merge et ve canlıya al",true)).toEqual({repositories:['umitalgan061-sudo/retake'],actions:['open','merge']});
});
