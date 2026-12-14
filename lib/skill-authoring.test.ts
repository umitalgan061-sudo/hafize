import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSkillAuthoringService, nextVersion } from './skill-authoring.ts';
import { createSkillsRegistry } from './skills-registry.ts';
import { createSandboxRunner } from './sandbox-runner.ts';
import { createActionJournal } from './action-journal.ts';
import { openHafizeDb } from './hafize-db.ts';

const sandbox = createSandboxRunner();

function service(dir: string, allowed: readonly string[] = ['notes.write', 'web.read']) {
  const registry = createSkillsRegistry();
  return createSkillAuthoringService({
    register: (manifest) => registry.replaceUser(manifest),
    getSource: (name) => registry.get(name)?.source,
    unregister: (name) => registry.unregister(name),
    has: (name) => Boolean(registry.get(name)),
    userSkillsDir: dir,
    sandbox,
    authorizeTool: (tool) => ({ allowed: allowed.includes(tool) })
  });
}

const baseManifest = {
  name: 'standup-note',
  description: 'GÃ¼nlÃ¼k durum notunu standart biÃ§imde yazar.',
  triggers: ['standup', 'durum'],
  allowedTools: ['notes.write'],
  parameters: { type: 'object', properties: { done: { type: 'string' }, next: { type: 'string' } }, required: ['done'], additionalProperties: false },
  prompt: 'Verilen bilgilerle kÄ±sa bir standup notu yaz.'
};

describe('skill authoring', () => {
  it('bumps versions', () => {
    expect(nextVersion(null)).toBe('1.0.0');
    expect(nextVersion('1.2.3')).toBe('1.2.4');
    expect(nextVersion('1.2.3', 'minor')).toBe('1.3.0');
    expect(nextVersion('1.2.3', 'major')).toBe('2.0.0');
  });

  it('writes a manifest, registers it and makes it invocable', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hafize-author-'));
    const created = await service(dir).create({ manifest: baseManifest });
    expect(created).toMatchObject({ created: true, name: 'standup-note', version: '1.0.0' });
    expect(existsSync(join(dir, 'standup-note.json'))).toBe(true);
    // The manifest stays schema-clean; the version lives in the sidecar meta file.
    const onDisk = JSON.parse(readFileSync(join(dir, 'standup-note.json'), 'utf8'));
    expect(onDisk.version).toBeUndefined();
    const meta = JSON.parse(readFileSync(join(dir, 'standup-note.meta.json'), 'utf8'));
    expect(meta.version).toBe('1.0.0');
  });

  it('refuses a tool the agent does not already have', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hafize-author-'));
    await expect(service(dir, ['notes.write']).create({ manifest: { ...baseManifest, allowedTools: ['repo.write_branch'], execution: 'fork' } }))
      .rejects.toMatchObject({ code: 'SKILL_TOOL_ESCALATION:repo.write_branch' });
  });

  it('rejects an invalid manifest through the shared normalizer', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hafize-author-'));
    await expect(service(dir).create({ manifest: { ...baseManifest, name: 'Bad Name' } }))
      .rejects.toMatchObject({ code: 'INVALID_SKILL_NAME' });
    await expect(service(dir).create({ manifest: { ...baseManifest, prompt: '' } }))
      .rejects.toMatchObject({ code: 'INVALID_SKILL_PROMPT' });
  });

  it('refuses secrets in sandbox code', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hafize-author-'));
    await expect(service(dir).create({
      manifest: { ...baseManifest, handler: { type: 'sandbox', file: 'hook.js' } },
      code: 'const k = "nvapi-abcdefghijklmnopqrstuvwxyz012345"; return { ok: true };'
    })).rejects.toMatchObject({ code: 'SKILL_CODE_SECRET_MATERIAL' });
  });

  it('refuses node built-ins in sandbox code', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hafize-author-'));
    await expect(service(dir).create({
      manifest: { ...baseManifest, handler: { type: 'sandbox', file: 'hook.js' } },
      code: 'const fs = require("node:fs"); return {};'
    })).rejects.toMatchObject({ code: 'SKILL_CODE_FORBIDDEN_API' });
  });

  it('refuses code without a sandbox handler', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hafize-author-'));
    await expect(service(dir).create({ manifest: baseManifest, code: 'return 1;' }))
      .rejects.toMatchObject({ code: 'SKILL_CODE_WITHOUT_HANDLER' });
  });

  it('health-checks sandbox code before registering it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hafize-author-'));
    await expect(service(dir).create({
      manifest: { ...baseManifest, handler: { type: 'sandbox', file: 'hook.js' } },
      code: 'throw new Error("boom");',
      healthCheck: { done: 'x' }
    })).rejects.toMatchObject({ code: 'SKILL_HEALTH_CHECK_FAILED' });
    expect(existsSync(join(dir, 'hook.js'))).toBe(false);
    expect(existsSync(join(dir, 'standup-note.json'))).toBe(false);
  });

  it('registers a working sandbox skill and bumps the version on update', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hafize-author-'));
    const code = 'const text = `done: ${input.args.done}`; return { note: text };';
    const first = await service(dir).create({
      manifest: { ...baseManifest, handler: { type: 'sandbox', file: 'standup.js' }, returns: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] } },
      code,
      healthCheck: { done: 'a' }
    });
    expect(first.version).toBe('1.0.0');
    expect(existsSync(join(dir, 'standup.js'))).toBe(true);
    const second = await service(dir).create({
      manifest: { ...baseManifest, handler: { type: 'sandbox', file: 'standup.js' }, returns: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] } },
      code,
      healthCheck: { done: 'a' }
    });
    expect(second.version).toBe('1.0.1');
  });

  it('restores the previous files when a later step fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hafize-author-'));
    // One service instance (one registry) so the second create() is seen as an update.
    const svc = service(dir);
    const good = 'return { note: "ok" };';
    const manifestWithHandler = { ...baseManifest, handler: { type: 'sandbox', file: 'standup.js' }, returns: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] } };
    await svc.create({ manifest: manifestWithHandler, code: good, healthCheck: { done: 'a' } });
    const before = readFileSync(join(dir, 'standup-note.json'), 'utf8');
    await expect(svc.create({ manifest: manifestWithHandler, code: 'throw new Error("broken");', healthCheck: { done: 'a' } }))
      .rejects.toMatchObject({ code: 'SKILL_HEALTH_CHECK_FAILED' });
    expect(readFileSync(join(dir, 'standup-note.json'), 'utf8')).toBe(before);
    expect(readFileSync(join(dir, 'standup.js'), 'utf8')).toBe(good);
  });
});
describe('safe skill learning', () => {
  it('checks the current agent policy in addition to the platform ceiling', async () => {
    const dir = mkdtempSync(join(tmpdir(),'hafize-author-'));
    await expect(service(dir).create({manifest:baseManifest},()=>({allowed:false}))).rejects.toMatchObject({code:'SKILL_TOOL_ESCALATION:notes.write'});
    expect(existsSync(join(dir,'standup-note.json'))).toBe(false);
  });
  it('rejects shared handler files without modifying the first skill', async () => {
    const dir = mkdtempSync(join(tmpdir(),'hafize-author-'));
    const svc = service(dir);
    const manifest = {...baseManifest,handler:{type:'sandbox',file:'shared.js'}};
    await svc.create({manifest,code:'return 1;',healthCheck:{done:'x'}});
    await expect(svc.create({manifest:{...manifest,name:'other-note'},code:'return 2;',healthCheck:{done:'x'}})).rejects.toMatchObject({code:'SKILL_HANDLER_CONFLICT'});
    expect(readFileSync(join(dir,'shared.js'),'utf8')).toBe('return 1;');
  });
  it('validates candidate outputs before publishing the skill', async () => {
    const dir = mkdtempSync(join(tmpdir(),'hafize-author-'));
    const svc = service(dir);
    const manifest = {...baseManifest,handler:{type:'sandbox',file:'candidate.js'},returns:{type:'object',properties:{note:{type:'string'}},required:['note']}};
    await expect(svc.create({manifest,code:'return { wrong: true };',healthCheck:{done:'x'}})).rejects.toMatchObject({code:'SKILL_HEALTH_CHECK_RETURN_MISMATCH'});
    expect(existsSync(join(dir,'candidate.js'))).toBe(false);
  });
  it('rejects simultaneous authoring rather than racing version updates', async () => {
    const dir = mkdtempSync(join(tmpdir(),'hafize-author-'));
    const svc = service(dir);
    const manifest = {...baseManifest,handler:{type:'sandbox',file:'candidate.js'}};
    const first=svc.create({manifest,code:'return 1;',healthCheck:{done:'x'}});
    await expect(svc.create({manifest,code:'return 2;',healthCheck:{done:'x'}})).rejects.toMatchObject({code:'SKILL_AUTHORING_BUSY'});
    await expect(first).resolves.toMatchObject({version:'1.0.0'});
  });
  it('does not overwrite built-in registry entries', async () => {
    const registry = createSkillsRegistry();
    registry.register(baseManifest,{source:'builtin'});
    expect(()=>registry.replaceUser({...baseManifest,prompt:'changed'})).toThrow('SKILL_SOURCE_CONFLICT');
    expect(registry.get('standup-note')?.manifest.prompt).toBe(baseManifest.prompt);
  });
  it('restores disk files and retains the prior registry entry if registration fails',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'hafize-author-'));
    const registry=createSkillsRegistry();
    let reject=false;
    const svc=createSkillAuthoringService({register:manifest=>{if(reject)throw Error('registration failed');registry.replaceUser(manifest);},unregister:name=>registry.unregister(name),has:name=>Boolean(registry.get(name)),getSource:name=>registry.get(name)?.source,userSkillsDir:dir,sandbox,authorizeTool:()=>({allowed:true})});
    await svc.create({manifest:baseManifest});
    reject=true;
    await expect(svc.create({manifest:{...baseManifest,prompt:'new prompt'}})).rejects.toThrow('registration failed');
    expect(JSON.parse(readFileSync(join(dir,'standup-note.json'),'utf8')).prompt).toBe(baseManifest.prompt);
    expect(registry.get('standup-note')?.manifest.prompt).toBe(baseManifest.prompt);
  });
});

describe('versioned skill undo receipts',()=>{
  const manifest={...baseManifest,handler:{type:'sandbox',file:'note.js'}};
  it('restores previous code, manifest and version; then undoes the original creation',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'hafize-author-'));
    const svc=service(dir);
    const first=await svc.create({manifest,code:'return 1;',healthCheck:{done:'a'}},undefined,'owner');
    const second=await svc.create({manifest:{...manifest,prompt:'new'},code:'return 2;',healthCheck:{done:'a'}},undefined,'owner');
    expect(()=>svc.undo({name:first.name,revision:first.revision,ownerId:'owner'})).toThrow('SKILL_REVISION_CONFLICT');
    expect(()=>svc.undo({name:second.name,revision:second.revision,ownerId:'other'})).toThrow('SKILL_HISTORY_FORBIDDEN');
    expect(svc.undo({name:second.name,revision:second.revision,ownerId:'owner'})).toMatchObject({restored:true,version:'1.0.0'});
    expect(readFileSync(join(dir,'note.js'),'utf8')).toBe('return 1;');
    expect(JSON.parse(readFileSync(join(dir,'standup-note.json'),'utf8')).prompt).toBe(manifest.prompt);
    expect(svc.undo({name:first.name,revision:first.revision,ownerId:'owner'})).toMatchObject({restored:false,version:null});
    expect(existsSync(join(dir,'note.js'))).toBe(false);
    expect(existsSync(join(dir,'standup-note.json'))).toBe(false);
  });
  it('never replaces a handler changed outside the recorded revision',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'hafize-author-'));
    const svc=service(dir);
    const first=await svc.create({manifest,code:'return 1;',healthCheck:{done:'a'}});
    writeFileSync(join(dir,'note.js'),'return 9;');
    expect(()=>svc.undo({name:first.name,revision:first.revision,ownerId:'local'})).toThrow('SKILL_REVISION_CONFLICT');
    expect(readFileSync(join(dir,'note.js'),'utf8')).toBe('return 9;');
  });
  it('fences old handler files when a later version chooses a new filename',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'hafize-author-'));
    const svc=service(dir);
    await svc.create({manifest,code:'return 1;',healthCheck:{done:'a'}});
    const next=await svc.create({manifest:{...manifest,handler:{type:'sandbox',file:'next.js'}},code:'return 2;',healthCheck:{done:'a'}});
    writeFileSync(join(dir,'note.js'),'return 9;');
    expect(()=>svc.undo({name:next.name,revision:next.revision,ownerId:'local'})).toThrow('SKILL_REVISION_CONFLICT');
    expect(readFileSync(join(dir,'next.js'),'utf8')).toBe('return 2;');
  });
  it('uses a distinct receipt for recreated versions and rejects bundle-managed updates',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'hafize-author-'));
    const svc=service(dir);
    const first=await svc.create({manifest:baseManifest});
    svc.undo({name:first.name,revision:first.revision,ownerId:'local'});
    const second=await svc.create({manifest:baseManifest});
    expect(second.version).toBe(first.version);
    expect(second.revision).not.toBe(first.revision);
    expect(()=>svc.undo({name:first.name,revision:first.revision,ownerId:'local'})).toThrow('SKILL_HISTORY_UNAVAILABLE');
    writeFileSync(join(dir,'standup-note.bundle.json'),'{}');
    await expect(svc.create({manifest:baseManifest})).rejects.toMatchObject({code:'SKILL_BUNDLE_MANAGED'});
  });
});

it('integrates the skill receipt with the real owner-scoped action journal',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-author-'));
  const svc=service(dir),db=openHafizeDb(':memory:');
  try{
    const journal=createActionJournal({db});
    journal.registerCompensator('skill.remove',async(payload,{ownerId})=>svc.undo({name:payload.name,revision:payload.revision,ownerId}));
    const saved=await svc.create({manifest:baseManifest},undefined,'owner');
    const id=journal.record({ownerId:'owner',traceId:'t',tool:'skill_create',summary:'create',compensation:{type:'skill.remove',payload:{name:saved.name,revision:saved.revision}}});
    await expect(journal.undo(id,'other')).rejects.toMatchObject({code:'ACTION_NOT_FOUND'});
    await expect(journal.undo(id,'owner')).resolves.toMatchObject({undone:true,result:{restored:false}});
    expect(existsSync(join(dir,'standup-note.json'))).toBe(false);
    await expect(journal.undo(id,'owner')).rejects.toMatchObject({code:'ACTION_ALREADY_UNDONE'});
  }finally{db.close();}
});
it('does not undo a handler now referenced by another skill',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-author-'));
  const svc=service(dir);
  const manifest={...baseManifest,handler:{type:'sandbox',file:'shared.js'}};
  const saved=await svc.create({manifest,code:'return 1;',healthCheck:{done:'x'}});
  writeFileSync(join(dir,'other-note.json'),JSON.stringify({...manifest,name:'other-note'}));
  expect(()=>svc.undo({name:saved.name,revision:saved.revision,ownerId:'local'})).toThrow('SKILL_HANDLER_CONFLICT');
  expect(existsSync(join(dir,'shared.js'))).toBe(true);
});
