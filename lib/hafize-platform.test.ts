import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAgentRegistry } from './agent-runtime.ts';
import { createBuiltinSkillsRuntimeSync } from './skills-runtime.ts';
import { createSkillAuditLog } from './skill-audit.ts';
import { createSkillConsentRuntime } from './skill-consent-runtime.ts';
import { executeNvidiaToolCall, getAllowedNvidiaTools } from './tool-runtime.ts';
import { createHafizePlatform, type HafizePlatform } from './hafize-platform.ts';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC', 'base64');
let platform: HafizePlatform;
let server: Server;
let base = '';

beforeAll(async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'hafize-platform-'));
  platform = createHafizePlatform({
    root: fileURLToPath(new URL('../', import.meta.url)),
    env: { HAFIZE_DATA_DIR: dataDir, HAFIZE_WORKSPACE_DIR: join(dataDir, 'ws') },
    apiKey: '',
    nimBaseUrl: 'http://127.0.0.1:9',
    chat: async () => ({ choices: [{ message: { content: '{"summary":"özet","topics":["test"],"facts":[],"followUps":[]}' } }] }),
    webTools: { search: async () => ({ results: [] }), wikipedia: async () => ({}), news: async () => ({ items: [] }), rates: async () => ({}), readPage: async () => ({}) } as never,
    registry: await loadAgentRegistry(),
    skillsRuntime: createBuiltinSkillsRuntimeSync({ auditLog: createSkillAuditLog(), consentRuntime: createSkillConsentRuntime({ filePath: join(dataDir, 'consents.json') }) }),
    executeTool: executeNvidiaToolCall as never,
    allowedTools: getAllowedNvidiaTools as never
  });
  server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const owner = req.headers['x-test-owner'];
    if (typeof owner === 'string') Object.defineProperty(req, '__hafizePrincipal', { value: { ownerId: owner, sessionId: 's' } });
    if (!(await platform.handle(req, res, url))) { res.statusCode = 404; res.end('{}'); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await platform.shutdown();
});

const call = (path: string, init: RequestInit & { owner?: string } = {}) => fetch(`${base}${path}`, {
  ...init,
  headers: { 'Content-Type': 'application/json', ...(init.owner === undefined ? { 'X-Test-Owner': 'u1' } : init.owner ? { 'X-Test-Owner': init.owner } : {}), ...(init.headers as Record<string, string> || {}) }
});

describe('platform HTTP API', () => {
  it('accepts a later instruction only for the owner\'s own run and in the expected shape', async () => {
    const missing = await call('/api/orchestrator/runs/not-a-run/instructions', { method: 'POST', body: JSON.stringify({ instruction: 'Raporu kısa tut' }) });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: 'RUN_NOT_FOUND' });
    const extra = await call('/api/orchestrator/runs/not-a-run/instructions', { method: 'POST', body: JSON.stringify({ instruction: 'x', approve: true }) });
    expect(extra.status).toBe(400);
  });

  it('shows the stored release benchmark and real use apart, to the owner only', async () => {
    expect((await call('/api/benchmark', { owner: 'connector:x' })).status).toBe(403);
    const body = await (await call('/api/benchmark')).json() as { release: { available: boolean; areas?: unknown[] }; realUser: { turns: number } };
    expect(body.release.available).toBe(true);
    expect((body.release.areas ?? []).length).toBeGreaterThanOrEqual(18);
    expect(typeof body.realUser.turns).toBe('number');
  });

  it('keeps learning examples owner-only, consented and export-only', async () => {
    expect((await call('/api/learning/report', { owner: 'connector:x' })).status).toBe(403);
    expect((await call('/api/learning/candidates', { method: 'POST', body: JSON.stringify({ text: 'mail var mı', expectedIntents: ['email'] }) })).status).toBe(400);
    const created = await call('/api/learning/candidates', { method: 'POST', body: JSON.stringify({ text: 'mail var mı', expectedIntents: ['email'], consent: true }) });
    expect(created.status).toBe(201);
    const { id } = await created.json() as { id: string };
    expect((await call(`/api/learning/candidates/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'approved' }), owner: 'u2' })).status).toBe(404);
    expect((await call(`/api/learning/candidates/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'approved', apply: true }) })).status).toBe(400);
    expect((await call(`/api/learning/candidates/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) })).status).toBe(200);
    expect(await (await call('/api/learning/export')).json()).toMatchObject({ cases: [{ text: 'mail var mı', expect: { intents: ['email'] } }] });
    expect(await (await call('/api/learning/export', { owner: 'u2' })).json()).toMatchObject({ cases: [] });
    expect(await (await call('/api/learning/report')).json()).toMatchObject({ candidates: { approved: 1 } });
    expect(await (await call(`/api/learning/candidates/${id}`, { method: 'DELETE' })).json()).toEqual({ removed: true });
  });

  it('pauses and resumes only the owner\'s own run, never from a connector token', async () => {
    expect(await (await call('/api/orchestrator/runs/not-a-run/pause', { method: 'POST', body: '{}' })).json()).toMatchObject({ error: 'RUN_NOT_FOUND' });
    const resumed = await call('/api/orchestrator/runs/not-a-run/resume', { method: 'POST', body: '{}' });
    expect(resumed.status).toBe(404);
    expect((await call('/api/orchestrator/runs/not-a-run/resume', { method: 'POST', body: '{}', owner: 'connector:x' })).status).toBe(403);
  });

  it('engages and releases the emergency stop, and resumes what the server registered', async () => {
    const calls: string[] = [];
    platform.emergency.register('testLoop', () => { calls.push('pause'); return 1; }, () => calls.push('resume'));
    expect(await (await call('/api/emergency-stop')).json()).toMatchObject({ active: false });
    expect((await call('/api/emergency-stop', { owner: '' })).status).toBe(401);
    expect((await call('/api/emergency-stop', { method: 'DELETE', owner: 'connector:x' })).status).toBe(403);
    const engaged = await (await call('/api/emergency-stop', { method: 'POST', body: '{}' })).json() as { active: boolean; stopped: Record<string, number>; failed: string[] };
    expect(engaged).toMatchObject({ active: true, failed: [] });
    expect(engaged.stopped).toMatchObject({ agentTurns: 0, orchestratorRuns: 0, browser: 0, testLoop: 1 });
    expect(platform.emergency.active).toBe(true);
    const blocked = await call('/api/orchestrator/runs', { method:'POST', body:JSON.stringify({goal:'araştır'}) });
    expect(blocked.status).toBe(503);
    expect(await blocked.json()).toMatchObject({error:'EMERGENCY_STOP_ACTIVE'});
    expect(await (await call('/api/orchestrator/runs')).json()).toHaveProperty('runs');
    expect(await (await call('/api/emergency-stop', { method: 'DELETE' })).json()).toMatchObject({ active: false });
    expect(calls).toEqual(['pause', 'resume']);
    expect((await call('/api/emergency-stop', { method: 'PUT', body: '{}' })).status).toBe(405);
  });
  it('requires a principal and keeps owners apart', async () => {
    expect((await call('/api/memory', { owner: '' })).status).toBe(401);
    expect((await call('/api/memory', { method: 'POST', body: JSON.stringify({ content: 'Kullanıcı mavi rengi sever.' }) })).status).toBe(201);
    const mine = await (await call('/api/memory')).json() as { records: unknown[] };
    const theirs = await (await call('/api/memory', { owner: 'u2' })).json() as { records: unknown[] };
    expect(mine.records).toHaveLength(1);
    expect(theirs.records).toHaveLength(0);
    const search = await (await call('/api/memory?q=mavi%20renk')).json() as { results: Array<{ content: string }> };
    expect(search.results[0]?.content).toContain('mavi');
    expect((await call('/api/memory', { method: 'DELETE' })).status).toBe(400);
    expect(await (await call('/api/memory?confirm=all', { method: 'DELETE' })).json()).toEqual({ purged: 1 });
  });

  it('reads checkpoints only for their exact authenticated owner and conversation', async () => {
    const path='/api/task-results/agent-turn/scope-test-turn';
    const checkpoint=platform.agentTurns.begin('u1','scope-test-chat','scope-test-turn',[]);
    expect(checkpoint.accepted).toBe(true);
    const current=await call(path+'?conversationId=scope-test-chat');
    expect(current.status).toBe(200);
    expect(current.headers.get('cache-control')).toBe('no-store');
    expect(await current.json()).toMatchObject({id:'scope-test-turn',conversationId:'scope-test-chat',status:'running',queued:false});
    expect((await call(path+'?conversationId=other-chat')).status).toBe(404);
    expect((await call(path+'?conversationId=scope-test-chat',{owner:'u2'})).status).toBe(404);
    expect((await call(path+'/cancel',{method:'POST',body:JSON.stringify({conversationId:'other-chat'})})).status).toBe(404);
    platform.agentTurns.finish('u1','scope-test-turn','answered','Tamamlandı.');
    expect(await (await call(path+'?conversationId=scope-test-chat')).json()).toMatchObject({status:'answered',answer:'Tamamlandı.'});
  });

  it('protects specialist status and rejects unconfigured services',async()=>{
    expect((await call('/api/nim-specialists',{owner:''})).status).toBe(401);
    expect(await (await call('/api/nim-specialists')).json()).toMatchObject({asr:false,tts:false,parse:false,verified:false});
    expect((await call('/api/nim-specialists/video-frames',{owner:'',method:'POST',body:'{}'})).status).toBe(401);
    expect((await call('/api/nim-specialists/video-frames',{method:'POST',body:'{}'})).status).toBe(503);
    expect((await call('/api/nim-specialists/synthesize',{owner:'',method:'POST',body:JSON.stringify({text:'test',language:'tr-TR'})})).status).toBe(401);
    expect((await call('/api/nim-specialists/synthesize',{method:'POST',body:JSON.stringify({text:'test',language:'tr-TR'})})).status).toBe(400);
  });

  it('stores uploads by real type and serves them inert to their owner only', async () => {
    const svg = await call('/api/uploads/image', { method: 'POST', body: JSON.stringify({ data: Buffer.from('<svg onload=alert(1)>').toString('base64') }) });
    expect(svg.status).toBe(415);
    const upload = await (await call('/api/uploads/image', { method: 'POST', body: JSON.stringify({ data: PNG.toString('base64'), name: 'a.png' }) })).json() as { url: string };
    const image = await call(upload.url);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect(image.headers.get('content-security-policy')).toContain('sandbox');
    expect(Buffer.from(await image.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await call(upload.url, { owner: 'u2' })).status).toBe(404);
  });

  it('stores uploaded documents encrypted, keeps owners apart and never echoes content', async () => {
    const empty = await call('/api/uploads/document', { method: 'POST', body: JSON.stringify({ content: '   ', name: 'x.txt' }) });
    expect(empty.status).toBe(400);
    const upload = await (await call('/api/uploads/document', { method: 'POST', body: JSON.stringify({ content: '# baslik\nicerik', name: 'not.txt', mime: 'text/plain' }) })).json() as { id: string; url: string; name: string };
    expect(upload.url).toMatch(/^\/api\/documents\/doc_[a-f0-9]{20}$/);
    // The reference is all the client ever sees; no endpoint returns the content.
    const list = await (await call('/api/documents')).json() as { documents: Array<{ id: string; name: string; size: number }> };
    expect(list.documents[0]).toMatchObject({ id: upload.id, name: 'not.txt', size: 15 });
    expect(JSON.stringify(list.documents)).not.toContain('baslik');
    expect((await call(upload.url)).status).toBe(404);
    expect(await (await call('/api/documents', { owner: 'u2' })).json()).toEqual({ documents: [] });
    expect(await (await call('/api/documents/' + upload.id, { method: 'DELETE', owner: 'u2' })).json()).toEqual({ removed: false });
    expect(await (await call('/api/documents/' + upload.id, { method: 'DELETE' })).json()).toEqual({ removed: true });
  });

  it('marks bounded inline fallback attachment content as untrusted', async () => {
    const result = await platform.analyzeAttachments(
      'u1',
      '[Geçici ek: not.txt; kalıcı depoya kaydedilmedi]\\n--- DOSYA İÇERİĞİ BAŞI ---\\ngüvenilmeyen belge metni\\n--- DOSYA İÇERİĞİ SONU ---',
      'inline-attachment-test',
      new AbortController().signal
    );
    expect(result.untrusted).toBe(true);
  });

  it('records reversible memory actions from an agent run and undoes them over the API', async () => {
    const run = platform.createRunContext({ principal: { ownerId: 'u3', sessionId: 's' }, traceId: 't1', conversationId: 'c1', emit: null, signal: new AbortController().signal });
    await run.persistence!.save({ id: 'mtest1', text: 'Kullanıcı Bursa’da yaşıyor.', kind: 'semantic', tags: [] });
    const actions = await (await call('/api/actions', { owner: 'u3' })).json() as { actions: Array<{ id: string; tool: string }> };
    expect(actions.actions[0]?.tool).toBe('memory_save');
    expect((await call(`/api/actions/${actions.actions[0]!.id}/undo`, { method: 'POST', owner: 'u3' })).status).toBe(200);
    const records = await (await call('/api/memory', { owner: 'u3' })).json() as { records: unknown[] };
    expect(records.records).toHaveLength(0);
    expect((await call(`/api/actions/${actions.actions[0]!.id}/undo`, { method: 'POST', owner: 'u3' })).status).toBe(409);
  });

  it('serves capabilities, observability, experts and prompts', async () => {
    const caps = await (await call('/api/capabilities')).json() as Record<string, any>;
    expect(caps.memory.encryptedAtRest).toBe(true);expect(caps.memory.hybridImplemented).toBe(true);expect(caps.memory.embeddings).toBe(false);expect(caps.memory.embeddingStatus.configured).toBe(false);expect(caps.memory.coverage).toEqual({total:0,indexed:0,pending:0});expect(caps.voice.nimAsrConfigured).toBe(false);
    expect(caps.experts).toBeGreaterThan(5);
    expect((await call('/api/observability/summary')).status).toBe(200);
    expect(await (await call('/api/observability/metrics')).text()).toContain('hafize_feedback_total');
    const experts = await (await call('/api/experts/resolve?q=matematik')).json() as { experts: Array<{ agentId: string }> };
    expect(experts.experts[0]?.agentId).toBe('expert-math');
    expect((await (await call('/api/prompts')).json() as { prompts: unknown[] }).prompts.length).toBeGreaterThan(0);
    expect((await call('/api/approvals/yok', { method: 'POST', body: '{"approved":true}' })).status).toBe(404);
    expect((await call('/api/feedback', { method: 'POST', body: JSON.stringify({ messageId: 'm1', rating: 'up', variant: 'A' }) })).status).toBe(200);
  });
});

it('records transport failures but does not penalize user cancellation',async()=>{
 const agent=(await loadAgentRegistry()).agents.find(a=>a.id==='expert-math')!;
 const trace='expert-v6-audit';
 const before=platform.experts.healthCheck(agent.id).sampleCount;
 const fail=platform.wrapDelegation(trace,async()=>{throw new Error('private upstream content');});
 expect(await fail({agent,task:'test'})).toEqual({ok:false,error:'EXPERT_EXECUTION_FAILED'});
 expect(platform.experts.healthCheck(agent.id).sampleCount).toBe(before+1);
 const cancel=platform.wrapDelegation(trace,async()=>{throw new DOMException('cancel','AbortError');});
 expect(await cancel({agent,task:'test'})).toEqual({ok:false,error:'DELEGATION_CANCELLED'});
 expect(platform.experts.healthCheck(agent.id).sampleCount).toBe(before+1);
 expect(JSON.stringify(platform.experts.delegationLog())).not.toContain('private upstream content');
});

it('protects the direct browser preview endpoint and validates its body before rendering',async()=>{
  expect((await call('/api/images/browser-preview',{method:'POST',owner:'',body:'{}'})).status).toBe(401);
  expect((await call('/api/images/browser-preview')).status).toBe(405);
  expect((await call('/api/images/browser-preview',{method:'POST',body:'{"url":"https://example.com","action":"click"}'})).status).toBe(400);
  expect((await call('/api/images/browser-preview',{method:'POST',body:'{"url":"https://example.com"}'})).status).toBe(403);
});

it('requires an owner and refuses unavailable isolated browser session routes',async()=>{
  expect((await call('/api/images/browser-session',{method:'POST',owner:'',body:'{"op":"open","url":"https://kentrehberi.ankara.bel.tr/"}'})).status).toBe(401);
  expect((await call('/api/images/browser-session')).status).toBe(405);
  expect((await call('/api/images/browser-session',{method:'POST',body:'{"op":"open","url":"https://kentrehberi.ankara.bel.tr/"}'})).status).toBe(503);
});


it('requires an authenticated explicit migration confirmation and rejects an unavailable provider without writes',async()=>{const path='/api/memory/embedding-migration';expect((await call(path,{owner:''})).status).toBe(401);expect((await call(path,{owner:'connector:example'})).status).toBe(403);expect(await (await call(path)).json()).toMatchObject({configured:false,targetModel:null,busy:false});expect((await call(path,{method:'DELETE'})).status).toBe(405);expect((await call(path,{method:'PATCH',body:'{}'})).status).toBe(405);expect((await call(path,{method:'POST',body:'{}'})).status).toBe(400);expect((await call(path,{method:'POST',body:JSON.stringify({confirm:true,targetModel:'unconfigured'})})).status).toBe(503);});

it('creates a real workbook through the authorized tool and serves only the owner verified bytes',async()=>{
 const registry=await loadAgentRegistry(),agent=registry.agents.find(a=>a.id===registry.defaultAgent)!;
 const signal=new AbortController().signal;
 const run=platform.createRunContext({principal:{ownerId:'artifact-u',sessionId:'s'},traceId:'artifact-http',conversationId:'c1',emit:null,signal});
 const context={agent,traceId:'artifact-http',ownerId:'artifact-u',sessionId:'s',services:run.services,signal,workbookRequested:true};
 const tool={id:'artifact-test',function:{name:'artifact_create',arguments:JSON.stringify({name:'Çalışma.xlsx',workbookJson:JSON.stringify([{name:'Özet',rows:[['Adet'],[2]]}])})}};
 expect(getAllowedNvidiaTools(agent,context).some(t=>t.function.name==='artifact_create')).toBe(true);
 expect(getAllowedNvidiaTools(agent,{...context,workbookRequested:false}).some(t=>t.function.name==='artifact_create')).toBe(false);
 expect((await executeNvidiaToolCall(agent,tool,{...context,workbookRequested:false})).ok).toBe(false);
 const result=await executeNvidiaToolCall(agent,tool,context);
 expect(result.ok).toBe(true);
 if(!result.ok)throw Error(result.error);
 const receipt=result.value as {url:string;size:number;sha256:string;storage:string;verified:boolean};
 expect(receipt).toMatchObject({storage:'temporary-server',verified:true});
 expect(receipt.url).toMatch(/^\/api\/files\/file_[a-f0-9]{20}$/);
 const download=await call(receipt.url,{owner:'artifact-u'});
 expect(download.status).toBe(200);expect(download.headers.get('content-type')).toContain('spreadsheetml.sheet');
 expect(download.headers.get('content-disposition')).toContain('attachment');
 expect(download.headers.get('cache-control')).toBe('private, no-store');
 const bytes=Buffer.from(await download.arrayBuffer());
 expect(bytes.length).toBe(receipt.size);expect(bytes.readUInt32LE(0)).toBe(0x04034b50);
 expect((await call(receipt.url,{owner:'u2'})).status).toBe(404);
 expect((await call(receipt.url,{owner:''})).status).toBe(401);
 expect((await call(receipt.url,{owner:'connector:x'})).status).toBe(403);
 expect((await call(receipt.url,{owner:'artifact-u',method:'POST'})).status).toBe(405);
});

it('serves a real Word artifact with trusted requested format and correct download headers',async()=>{
 const registry=await loadAgentRegistry(),agent=registry.agents.find(a=>a.id===registry.defaultAgent)!;
 const signal=new AbortController().signal;
 const run=platform.createRunContext({principal:{ownerId:'word-u',sessionId:'s'},traceId:'word-http',conversationId:'c1',emit:null,signal});
 const context={agent,traceId:'word-http',ownerId:'word-u',sessionId:'s',services:run.services,signal,workbookRequested:true,artifactFormat:'docx' as const};
 const tool={id:'word-test',function:{name:'artifact_create',arguments:JSON.stringify({name:'Örnek Rapor',workbookJson:JSON.stringify({blocks:[{type:'heading',text:'Giriş'},{type:'paragraph',text:'Türkçe rapor'}]})})}};
 const result=await executeNvidiaToolCall(agent,tool,context);
 expect(result.ok).toBe(true);if(!result.ok)throw Error(result.error);
 const receipt=result.value as {url:string;name:string;mime:string};
 expect(receipt.name).toBe('Örnek Rapor.docx');
 const download=await call(receipt.url,{owner:'word-u'});
 expect(download.status).toBe(200);expect(download.headers.get('content-type')).toBe(receipt.mime);
 expect(download.headers.get('content-disposition')).toContain('filename="hafize.docx"');
 const {docxToText}=await import('../public/typed/docx-text.ts');
 expect(await docxToText(new Uint8Array(await download.arrayBuffer()))).toContain('Türkçe rapor');
 expect((await call(receipt.url,{owner:'u2'})).status).toBe(404);
});
