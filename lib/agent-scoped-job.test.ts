import {describe,it,expect,vi} from 'vitest';
import {developmentTaskDigest} from './agent-delivery-resume.ts';
import {createScopedJob,jobMayResume,scopedInterruptionMayResume,jobQueueScore,nextJobAttempt,publicJobSnapshot,scopedJobRequest,scopedWorkerMode,SCOPED_JOB_MAX_RESTARTS,SCOPED_JOB_POLL_MS} from './agent-scoped-job.ts';
import {initialRequestedFileTarget,requestedFileList} from './github-run-evidence.ts';
import {createScopedWorker,scopedWorkerTransport} from './agent-scoped-worker.ts';
const request='GitHub deposu: owner/game\nMevcut hafize/auto-game dalında projeyi geliştir.\nAşağıdaki dosyaları düzenle ve commit et:\n1. game/a.js\n2. game/b.js\nYeni dal veya PR oluşturma. Merge ve canlı yayın yapma.';
const start=1000,sessionId='a'.repeat(64),model='nvidia/test-model';
const taskDigest=developmentTaskDigest(request);
const job=createScopedJob(request,model,sessionId,start)!;
const snapshot={status:'running',pending:[],taskDigest,autoJob:job};
describe('bounded durable job',()=>{
 it('limits default idle queue polling to once per two minutes',()=>{
  expect(SCOPED_JOB_POLL_MS).toBe(120_000);
 });
 it('recognizes the actual edit-and-commit heading',()=>{
  expect(requestedFileList(request)).toEqual(['game/a.js','game/b.js']);
  expect(initialRequestedFileTarget(request,new Set())).toEqual({repository:'owner/game',branch:'hafize/auto-game',path:'game/a.js'});
  expect(scopedJobRequest(request)).toBe(true);
  expect(job.deadline-start).toBe(3*60*60_000);
 });
 it('rejects release, changed scope, secrets and unauthenticated sessions',()=>{
  for(const value of [request+'\nMerge et.',request.replace('Yeni dal veya PR oluşturma.','Yeni dal oluştur.'),request.replace('Merge ve canlı yayın yapma.',''),request+'\napi_key=nvapi-abcdefghijklmnopqrstuv0123456789',request.replace('game/b.js','../secret.js'),request.replace('game/b.js','game/package.json')])expect(createScopedJob(value,model,sessionId,start)).toBeNull();
  expect(createScopedJob(request,model,'bad-session',start)).toBeNull();
 });
 it('enforces expiry, pending-write fences and hides executable metadata',()=>{
  expect(jobMayResume(snapshot,start)).toBe(true);
  expect(jobQueueScore(snapshot,start+5000,start)).toBe(start+5000);
  expect(jobQueueScore({...snapshot,status:'interrupted'},0,start)).toBe(start);
  expect(jobMayResume({...snapshot,pending:[{}]},start)).toBe(false);
  expect(jobMayResume({...snapshot,status:'cancelled'},start)).toBe(false);
  expect(jobMayResume({...snapshot,status:'incomplete'},start)).toBe(false);
  expect(jobMayResume({...snapshot,taskDigest:'b'.repeat(64)},start)).toBe(false);
  expect(nextJobAttempt(snapshot,start)?.restarts).toBe(1);
  expect(nextJobAttempt({...snapshot,autoJob:{...job,restarts:SCOPED_JOB_MAX_RESTARTS}},start)).toBeNull();
  expect(nextJobAttempt(snapshot,job.deadline)).toBeNull();
  const view=publicJobSnapshot({...snapshot,status:'interrupted'},true);
  expect(view).toMatchObject({status:'running',queued:true,workerRestarts:0});
  expect(JSON.stringify(view)).not.toContain(sessionId);
  expect(view).not.toHaveProperty('autoJob');
 });
});
it('does not overlap claims or start after shutdown',async()=>{
 let release!:()=>void;
 const run=vi.fn(()=>new Promise<void>(r=>{release=r;}));
 const worker=createScopedWorker({load:async()=>[1,2],run,available:()=>true});
 const first=worker.tick();await Promise.resolve();await worker.tick();
 expect(run).toHaveBeenCalledTimes(1);
 worker.stop();release();await first;await worker.tick();
 expect(run).toHaveBeenCalledTimes(1);
});
it('reports failed queue reads and does not run an unavailable worker',async()=>{
 const run=vi.fn(async()=>{}),report=vi.fn();
 await createScopedWorker({load:async()=>{throw Error('down');},run,available:()=>true,report}).tick();
 expect(report).toHaveBeenCalledWith('load_failed',{code:'AGENT_JOURNAL_UNAVAILABLE',retryInMs:SCOPED_JOB_POLL_MS,failures:1});expect(run).not.toHaveBeenCalled();
 await createScopedWorker({load:async()=>[1],run,available:()=>false}).tick();
 expect(run).not.toHaveBeenCalled();
});
it('discards internal responses and exposes no public auth header',async()=>{
 const {req,res}=scopedWorkerTransport({ownerId:'owner',sessionId});
 expect(req.headers).toEqual({accept:'application/json'});
 expect(res.headersSent).toBe(false);res.setHeader('X-Test','yes');res.writeHead(202);
 expect(res.getHeader('x-test')).toBe('yes');expect(res.headersSent).toBe(true);expect(res.statusCode).toBe(202);
 const done=new Promise<void>(r=>res.once('finish',r));res.end('discard');await done;expect(res.writableEnded).toBe(true);
 expect(scopedWorkerMode(undefined)).toBe('embedded');expect(scopedWorkerMode('worker')).toBe('worker');
});

it('allows explicit version-only package repair and a one-file scoped job, not arbitrary configuration',()=>{
 const manifest=request.replace('game/b.js','game/package.json')+'\nMediaPipe bağımlılıklarının yayımlanmış sürümlerini doğrula. ETARGET hatasını gider.';
 expect(createScopedJob(manifest,model,sessionId,start)).not.toBeNull();
 expect(createScopedJob(request.replace('\n2. game/b.js',''),model,sessionId,start)).not.toBeNull();
 expect(createScopedJob(manifest.replace('game/package.json','game/config.json'),model,sessionId,start)).toBeNull();
 expect(createScopedJob(manifest.replace('game/package.json','game/package-lock.json'),model,sessionId,start)).toBeNull();
 const old={...snapshot,autoJob:{...job,restarts:3}};
 expect(jobMayResume(old,start)).toBe(true);
 expect(jobMayResume({...old,autoJob:{...job,restarts:8}},start)).toBe(false);
});

it('admits a Turkish existing-branch Python practice maintenance request without allowing publication',()=>{
 const python='GitHub deposu: owner/USB-Question-Assistant-v1.0\n\nMevcut hafize/auto-usb-practice-reliability dalında projeyi geliştir.\n\nAşağıdaki dosyaları düzenle ve commit et:\n1. core.py\n2. app.py\n3. tests/test_core.py\n\nGörünür alıştırma modunda OCR doğruluğunu, yerel model performansını, arayüzü ve hata yönetimini kapsamlı şekilde geliştir. Regresyon testlerini artır. Gerçek dosya değişikliklerini ve commit kayıtlarını doğrula.\n\nYeni dal veya PR oluşturma. Merge ve canlı yayın yapma.';
 expect(requestedFileList(python)).toEqual(['core.py','app.py','tests/test_core.py']);
 expect(createScopedJob(python,model,sessionId,start)).not.toBeNull();
 expect(createScopedJob(python+'\nPR oluştur.',model,sessionId,start)).toBeNull();
});

it('publishes only exact scoped file receipts as progress, without exposing the job request',()=>{
 const request='GitHub deposu: owner/game\nMevcut hafize/auto-game dalında projeyi geliştir.\nAşağıdaki dosyaları düzenle ve commit et:\n1. core.py\n2. tests/test_core.py\nYeni dal veya PR oluşturma. Merge ve canlı yayın yapma.';
 const autoJob=createScopedJob(request,'nvidia/model','a'.repeat(64),1000)!;
 expect(autoJob).toBeTruthy();
 const file={kind:'file',repository:'owner/game',branch:'hafize/auto-game',path:'core.py',commitSha:'b'.repeat(40),blobSha:'c'.repeat(40)};
 const snapshot={status:'running',pending:[],autoJob,taskDigest:developmentTaskDigest(request),receipts:[file,file,{...file,path:'tests/test_core.py',branch:'other'},{...file,path:'tests/test_core.py',commitSha:'bad'}]};
 const view=publicJobSnapshot(snapshot,false);
 expect(view).toMatchObject({startedAt:1000,totalFiles:2,completedFiles:1});
 expect(view).not.toHaveProperty('autoJob');expect(JSON.stringify(view)).not.toContain(request);
});

it('resumes only known transient interruptions and preserves all journal fences',()=>{
 const retry='model_round: NVIDIA_CHAT_ERROR (HTTP 503)';
 expect(scopedInterruptionMayResume(snapshot,undefined,retry,start)).toBe(true);
 expect(scopedInterruptionMayResume(snapshot,'AGENT_TURN_SERVER_SHUTDOWN',null,start)).toBe(true);
 for(const status of [401,403,404,429,500])expect(scopedInterruptionMayResume(snapshot,undefined,'model_round: NVIDIA_CHAT_ERROR (HTTP '+status+')',start)).toBe(false);
 for(const reason of ['AGENT_TURN_CANCELLED','CLIENT_DISCONNECTED','REQUEST_TIMEOUT','AGENT_ABORTED'])expect(scopedInterruptionMayResume(snapshot,reason,retry,start)).toBe(false);
 expect(scopedInterruptionMayResume({...snapshot,pending:[{}]},undefined,retry,start)).toBe(false);
 expect(scopedInterruptionMayResume({...snapshot,taskDigest:'b'.repeat(64)},undefined,retry,start)).toBe(false);
 expect(scopedInterruptionMayResume({...snapshot,autoJob:{...job,restarts:SCOPED_JOB_MAX_RESTARTS}},undefined,retry,start)).toBe(false);
 expect(scopedInterruptionMayResume(snapshot,undefined,retry,job.deadline)).toBe(false);
 expect(scopedInterruptionMayResume(snapshot,undefined,'model_round: MODEL_LAB_BUDGET (HTTP 503)',start)).toBe(false);
});

it('exposes server-verified broad-plan counts for non-worker tasks',()=>{
 const progress={stage:'reviewing',at:1000,totalFiles:3,completedFiles:1};
 expect(publicJobSnapshot({status:'running',pending:[],progress},false)).toMatchObject({totalFiles:3,completedFiles:1});
 expect(publicJobSnapshot({status:'running',pending:[],progress:{...progress,completedFiles:4}},false)).not.toHaveProperty('totalFiles');
});

 it('backs off quota failures for an hour and recovers without replaying jobs',async()=>{
 let clock=1000,down=true;const run=vi.fn(async()=>{}),report=vi.fn();
 const load=vi.fn(async()=>{if(down)throw Object.assign(Error('private raw error'),{code:'AGENT_JOURNAL_QUOTA'});return [1];});
 const worker=createScopedWorker({load,run,available:()=>true,report,now:()=>clock});
 await worker.tick();clock+=60000;await worker.tick();expect(load).toHaveBeenCalledTimes(1);expect(run).not.toHaveBeenCalled();expect(JSON.stringify(report.mock.calls)).not.toContain('private raw');
 down=false;clock+=3540000;await worker.tick();expect(run).toHaveBeenCalledTimes(1);expect(worker.status().failures).toBe(0);expect(report).toHaveBeenCalledWith('load_recovered',{code:'AGENT_JOURNAL_QUOTA',retryInMs:0,failures:1});
 });
 it('reduces idle polling to one read per two minutes',async()=>{let clock=1000;const load=vi.fn(async()=>[]);const worker=createScopedWorker({load,run:async()=>{},available:()=>true,now:()=>clock});await worker.tick();clock+=30000;await worker.tick();expect(load).toHaveBeenCalledTimes(1);clock+=90000;await worker.tick();expect(load).toHaveBeenCalledTimes(2);});

it('rechecks admission after an asynchronous queue read before starting a job',async()=>{
 let active=false;let loaded!:(rows:number[])=>void;
 const run=vi.fn(async()=>{});
 const worker=createScopedWorker({load:()=>new Promise<number[]>(r=>{loaded=r;}),run,available:()=>!active});
 const pending=worker.tick();await Promise.resolve();active=true;loaded([1]);await pending;
 expect(run).not.toHaveBeenCalled();
});
