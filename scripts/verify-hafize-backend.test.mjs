import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyBackend} from './verify-hafize-backend.mjs';
const sha='a'.repeat(40);
const worker={ok:true,mode:'isolated-browser-worker',protocol:2,commit:sha,source:'sha256:'+'b'.repeat(16),generalWeb:false};
const engine={commit:sha,worker:worker.source,companion:'sha256:'+'d'.repeat(16)};
const replies={'/api/health/live':{status:'ok',revision:sha},'/api/browser/versions':engine,'/health':worker,'/api/health':{status:'ok',nvidiaConfigured:true,githubWriteConfigured:false,secret:'never report raw health'},'/api/health/ready':{status:'ready',state:'degraded'},'/release.json':{commit:sha}};
const response=(path,overrides={})=>new Response(JSON.stringify({...replies[path],...overrides}));
test('accepts a previous worker commit when its source fingerprint matches the current backend',async()=>{
 const olderWorker={...worker,commit:'c'.repeat(40)};
 const report=await verifyBackend({expectedRevision:sha,fetchImpl:async url=>{const path=new URL(url).pathname;return new Response(JSON.stringify(path==='/health'?olderWorker:replies[path]));}});
 assert.equal(report.revisionsMatch,true);
 assert.equal(report.browserWorkerHealthy,true);
 assert.equal(report.browserWorkerRevision,olderWorker.commit);
 assert.equal(report.browserWorkerProtocol,2);
 assert.equal(report.browserWorkerSourceFingerprint,worker.source);
 assert.equal(report.browserWorkerExpectedSourceFingerprint,engine.worker);
 assert.equal(report.browserWorkerSourceMatches,true);
 assert.equal(report.nvidiaConfigured,true);
 assert.equal(report.providerInferenceTested,false);
 assert.equal(report.ownerSessionTested,false);
 assert.equal(JSON.stringify(report).includes('secret'),false);
});
test('fails closed on missing revision or unexpected backend commit',async()=>{
 await assert.rejects(verifyBackend({expectedRevision:'b'.repeat(40),fetchImpl:async()=>response('/api/health/live')}),/BACKEND_REVISION_MISMATCH/);
 await assert.rejects(verifyBackend({fetchImpl:async()=>new Response(JSON.stringify({status:'ok'}))}),/BACKEND_REVISION_UNAVAILABLE/);
});
test('fails closed when the worker is unhealthy or its source differs from the expected fingerprint',async()=>{
 await assert.rejects(verifyBackend({fetchImpl:async url=>{const path=new URL(url).pathname;return response(path,path==='/health'?{ok:false}:{});}}),/BROWSER_WORKER_HEALTH_INVALID/);
 await assert.rejects(verifyBackend({fetchImpl:async url=>{const path=new URL(url).pathname;return response(path,path==='/health'?{source:'sha256:'+'c'.repeat(16)}:{});}}),/BROWSER_WORKER_SOURCE_MISMATCH/);
 await assert.rejects(verifyBackend({fetchImpl:async url=>{const path=new URL(url).pathname;return response(path,path==='/health'?{source:null}:{});}}),/BROWSER_WORKER_HEALTH_INVALID/);
});
test('fails closed when the backend does not publish a valid worker fingerprint',async()=>{
 await assert.rejects(verifyBackend({fetchImpl:async url=>{const path=new URL(url).pathname;return response(path,path==='/api/browser/versions'?{worker:null}:{});}}),/BROWSER_WORKER_EXPECTATION_INVALID/);
 await assert.rejects(verifyBackend({fetchImpl:async url=>{const path=new URL(url).pathname;return response(path,path==='/api/browser/versions'?{commit:'c'.repeat(40)}:{});}}),/BACKEND_ENGINE_REVISION_MISMATCH/);
});
test('reports blocked readiness as a diagnostic without hiding the HTTP 503 or exposing raw details',async()=>{
 const report=await verifyBackend({fetchImpl:async url=>{const path=new URL(url).pathname;if(path==='/api/health/ready')return new Response(JSON.stringify({status:'not_ready',state:'blocked'}),{status:503});if(path==='/api/health')return new Response(JSON.stringify({...replies[path],readiness:{components:{schedule:'blocked',model:'ready',auth:'ready',memory:'warning'},secret:'private'}}));return new Response(JSON.stringify(replies[path]));}});
 assert.equal(report.readinessHttp,503);
 assert.equal(report.readiness,'blocked');
 assert.equal(report.components.schedule,'blocked');
 assert.equal(report.nvidiaConfigured,true);
 assert.equal(JSON.stringify(report).includes('private'),false);
});
