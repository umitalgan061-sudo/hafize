// @ts-nocheck
// Skill authoring: turns a natural-language skill request into a validated manifest that is written
// to the user skills folder and registered live, so the agent can learn a repeatable capability once
// and keep it instead of re-deriving it from scratch on every request.
//
// Safety model: the manifest goes through the exact same normalizer as built-in skills
// (normalizeSkillManifest), the agent may not declare a tool it cannot itself use, sandbox handlers
// are health-checked before registration, and the previous version stays undoable via action_undo.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { normalizeSkillManifest, containsSecretMaterial, assertSkillParameters } from './skills-manifest.ts';
import { validateJsonSchema } from './expert-registry.ts';
import type { SandboxRunner } from './sandbox-runner.ts';

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const HANDLER_FILE = /^[a-z0-9][a-z0-9_-]{0,63}\.js$/;
const MAX_CODE_BYTES = 40_000;
const MAX_MANIFEST_BYTES = 32_768;
const MAX_HISTORY = 200;
const MAX_HISTORY_BYTES = 256_000;
const SKILL_NAME = /^[a-z][a-z0-9-]{1,63}$/;
const REVISION = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export class SkillAuthoringError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 400) { super(code); this.name = 'SkillAuthoringError'; this.code = code; this.status = status }
}

function fail(code: string, status = 400): never {
  throw new SkillAuthoringError(code, status);
}

export interface SkillAuthoringDeps {
  /** Atomically registers or replaces a validated user manifest. Must not remove an existing entry on failure. */
  readonly register: (manifest: unknown) => void;
  readonly unregister: (name: string) => void;
  readonly has: (name: string) => boolean;
  readonly getSource?: (name: string) => string | undefined;
  /** Folder holding the user skills (skills/user). */
  readonly userSkillsDir: string;
  readonly sandbox: SandboxRunner;
  /** Permissions the authoring agent already holds; a skill may not ask for more. */
  readonly authorizeTool: (tool: string) => { readonly allowed: boolean; readonly reason?: string };
  readonly now?: () => Date;
}

export interface SkillCreateRequest {
  readonly manifest: Record<string, unknown>;
  readonly code?: string;
  readonly healthCheck?: Record<string, unknown>;
}

export interface SkillCreateResult {
  readonly created: true;
  readonly name: string;
  readonly version: string;
  readonly revision: string;
  readonly execution: string;
  readonly riskLevel: string;
  readonly sideEffects: Readonly<Record<string, boolean>>;
  readonly tools: readonly string[];
}

/** Semver bump helper: null -> 1.0.0, 1.2.3 -> 1.2.4 (major/minor/patch supported). */
export function nextVersion(previous: string | null, level: 'major' | 'minor' | 'patch' = 'patch'): string {
  if (!previous) return '1.0.0';
  const parts = SEMVER.exec(previous);
  if (!parts) return '1.0.0';
  let major = Number(parts[1]);
  let minor = Number(parts[2]);
  let patch = Number(parts[3]);
  if (level === 'major') { major += 1; minor = 0; patch = 0; }
  else if (level === 'minor') { minor += 1; patch = 0; }
  else patch += 1;
  return `${major}.${minor}.${patch}`;
}

/**
 * Reads the installed version of a user skill from its sidecar meta file. The version deliberately
 * never enters the manifest: the shared manifest contract has no version field.
 */
export function readSkillVersion(dir: string, name: string): string | null {
  const file = join(dir, `${name}.meta.json`);
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    const version = typeof parsed.version === 'string' ? parsed.version.trim() : '';
    return version || null;
  } catch {
    return null;
  }
}

/**
 * Creates or updates a user skill end to end:
 *   validate manifest -> check tool authorization -> back up current files -> (optional) sandbox
 *   health check -> write files -> register live.
 * Any failure before registration restores the previous files, so a rejected skill never half-installs.
 */
export function createSkillAuthoringService(deps: SkillAuthoringDeps) {
  const now = deps.now ?? (() => new Date());
  let writing = false;

  function assertCodeSafe(code: string): void {
    if (typeof code !== 'string' || !code.trim()) fail('INVALID_SKILL_CODE');
    if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) fail('SKILL_CODE_TOO_LARGE');
    // The sandbox is the real boundary; these patterns only stop obviously dangerous shapes early.
    if (/\brequire\s*\(|\bprocess\.(?:env|binding|exit)\b|child_process|node:fs\b|node:child_process|Deno\.|Bun\./.test(code)) fail('SKILL_CODE_FORBIDDEN_API');
  }

  async function create(request: SkillCreateRequest, authorizeCurrent?: SkillAuthoringDeps['authorizeTool'], ownerId = 'local'): Promise<SkillCreateResult> {
    if (writing) fail('SKILL_AUTHORING_BUSY', 409);
    writing = true;
    try { return await createLocked(request, authorizeCurrent, ownerId); }
    finally { writing = false; }
  }

  async function createLocked(request: SkillCreateRequest, authorizeCurrent: SkillAuthoringDeps['authorizeTool'] | undefined, ownerId: string): Promise<SkillCreateResult> {
    const manifest = request?.manifest;
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) fail('INVALID_SKILL_MANIFEST');

    // 1. Normalize through the shared manifest contract (throws coded errors).
    const normalized = normalizeSkillManifest(manifest) as unknown as Record<string, unknown>;
    const name = String(normalized.name);
    const source = deps.getSource?.(name);
    if (source && source !== 'user') fail('SKILL_SOURCE_CONFLICT:'+name, 409);
    const handler = normalized.handler as { type?: string; file?: string; network?: boolean; timeoutMs?: number } | null;

    // 2. The agent cannot mint a skill that is more privileged than itself.
    const requested = [...(normalized.allowedTools as string[]), ...(normalized.requiredScopes as string[])] as string[];
    const unauthorized = requested.filter((tool) => {
      const decisions = [deps.authorizeTool(tool), ...(authorizeCurrent ? [authorizeCurrent(tool)] : [])];
      return decisions.some(decision => !decision.allowed && decision.reason !== 'approval_required');
    });
    if (unauthorized.length) fail(`SKILL_TOOL_ESCALATION:${unauthorized[0]}`, 403);

    // 3. Code contract for sandbox handlers.
    let code: string | null = null;
    if (handler?.type === 'sandbox') {
      code = typeof request.code === 'string' ? request.code : '';
      assertCodeSafe(code);
      if (containsSecretMaterial(code)) fail('SKILL_CODE_SECRET_MATERIAL');
      if (!HANDLER_FILE.test(String(handler.file))) fail('INVALID_SKILL_HANDLER_FILE');
    } else if (request.code !== undefined && String(request.code).trim()) {
      // Code without a sandbox handler is meaningless; refuse rather than silently drop it.
      fail('SKILL_CODE_WITHOUT_HANDLER');
    }

    if (Buffer.byteLength(JSON.stringify(manifest), 'utf8') > MAX_MANIFEST_BYTES) fail('SKILL_MANIFEST_TOO_LARGE');

    // 4. Versioning + rollback paths.
    const dir = deps.userSkillsDir;
    const previousVersion = readSkillVersion(dir, name);
    const version = nextVersion(previousVersion, 'patch');
    const manifestFile = join(dir, `${name}.json`);
    const metaFile = join(dir, `${name}.meta.json`);
    const handlerFile = handler?.type === 'sandbox' ? join(dir, String(handler.file)) : null;
    const tracked = [manifestFile, metaFile, handlerFile].filter(Boolean) as string[];
    if (existsSync(join(dir, name+'.bundle.json'))) fail('SKILL_BUNDLE_MANAGED', 409);
    mkdirSync(dir, { recursive: true });

    // A skill may update its own handler, never an unrelated skill's handler.
    // Existing unowned files and unreadable manifests fail closed.
    if (handlerFile) {
      let ownHandler = false;
      for (const file of readdirSync(dir).filter(file => file.endsWith('.json') && !file.endsWith('.meta.json') && !file.endsWith('.bundle.json'))) {
        let old: Record<string, any>;
        try { old = JSON.parse(readFileSync(join(dir,file),'utf8')); }
        catch { fail('SKILL_CATALOG_UNREADABLE', 409); }
        const references = [old.handler,old.compensate].some(h => h?.type === 'sandbox' && h.file === handler.file);
        if (!references) continue;
        if (file !== name+'.json' || old.name !== name) fail('SKILL_HANDLER_CONFLICT', 409);
        ownHandler = true;
      }
      if (existsSync(handlerFile) && !ownHandler) fail('SKILL_HANDLER_CONFLICT', 409);
    }

    // Check before touching any live file. A failed test cannot remove the old
    // version. Network is always off during authoring validation.
    if (handler?.type === 'sandbox' && code) {
      const args = request.healthCheck || {};
      assertSkillParameters(normalized, args);
      const check = await deps.sandbox.run({
        code, input: { args }, timeoutMs: Number(handler.timeoutMs) || 5_000,
        permissions: { network: false }
      });
      if (!check.ok) fail('SKILL_HEALTH_CHECK_FAILED', 422);
      if (normalized.returns && validateJsonSchema(check.result, normalized.returns).length)
        fail('SKILL_HEALTH_CHECK_RETURN_MISMATCH', 422);
    }

    // Capture the whole previous state before writing any new file. Failed
    // snapshot reads must never trigger a destructive rollback.
    const previous = new Map(tracked.map(file => [file, existsSync(file) ? readFileSync(file) : null]));
    const revision = randomUUID();
    const historyDir = join(dir,'.history');
    mkdirSync(historyDir,{recursive:true,mode:0o700});
    // Bounded local archive. Do not silently discard undo receipts that may
    // still be referenced by the action journal.
    if (readdirSync(historyDir).filter(file=>file.endsWith('.json')).length >= MAX_HISTORY)
      fail('SKILL_HISTORY_LIMIT',409);
    const next = new Map<string,string>([
      [manifestFile,JSON.stringify(manifest,null,2)],
      [metaFile,JSON.stringify({name,version,revision,updatedAt:now().toISOString()},null,2)]
    ]);
    if(handlerFile&&code)next.set(handlerFile,code);
    // Also fence previous handler and compensation files when switching
    // handlers; the old executable must not be silently replaced before undo.
    const priorManifest=previous.get(manifestFile);
    const preserved:Record<string,string>={};
    if(priorManifest){
      const old=normalizeSkillManifest(JSON.parse(priorManifest.toString('utf8')));
      for(const h of [old.handler,old.compensate]){
        if(h?.type!=='sandbox')continue;
        if(!HANDLER_FILE.test(h.file))fail('INVALID_SKILL_HANDLER_FILE');
        const file=join(dir,h.file);
        if(!next.has(file)){
          if(!existsSync(file))fail('SKILL_HANDLER_FILE_MISSING',409);
          preserved[h.file]=digest(readFileSync(file,'utf8'));
        }
      }
    }
    const historyFile=join(historyDir,revision+'.json');
    const receipt={
      name,version,revision,owner:digest(ownerId),
      files:[...next].map(([file,value])=>({file:file.slice(dir.length+1),before:previous.get(file)?.toString('utf8')??null,after:digest(value)})),
      preserved
    };
    const encoded=JSON.stringify(receipt);
    if(Buffer.byteLength(encoded)>MAX_HISTORY_BYTES)fail('SKILL_HISTORY_TOO_LARGE',409);
    writeFileSync(historyFile,encoded,{flag:'wx',mode:0o600});
    const touched: string[] = [];
    try {
      for(const [file,value] of next){touched.push(file);writeFileSync(file,value);}
      deps.register(manifest);
    } catch (error) {
      let rollbackFailed = false;
      for (const file of touched.reverse()) {
        try {
          const bytes = previous.get(file);
          if (bytes === null) rmSync(file, { force: true });
          else if (bytes !== undefined) writeFileSync(file, bytes);
        } catch { rollbackFailed = true; }
      }
      if (rollbackFailed) fail('SKILL_ROLLBACK_FAILED', 500);
      rmSync(historyFile,{force:true});
      throw error;
    }

    return {
      created: true,
      name,
      version,
      revision,
      execution: String(normalized.execution),
      riskLevel: String(normalized.riskLevel),
      sideEffects: normalized.sideEffects as Readonly<Record<string, boolean>>,
      tools: normalized.allowedTools as string[]
    };
  }

  /** Undo only the exact current revision, never a later edit or another owner's action. */
  function undo({name,revision,ownerId}:{name:unknown;revision:unknown;ownerId:string}){
    if(writing)fail('SKILL_AUTHORING_BUSY',409);
    if(typeof name!=='string'||!SKILL_NAME.test(name)||typeof revision!=='string'||!REVISION.test(revision))
      fail('SKILL_HISTORY_INVALID');
    writing=true;
    try{
      const dir=deps.userSkillsDir;
      const historyFile=join(dir,'.history',revision+'.json');
      if(!existsSync(historyFile))fail('SKILL_HISTORY_UNAVAILABLE',409);
      const raw=readFileSync(historyFile,'utf8');
      if(Buffer.byteLength(raw)>MAX_HISTORY_BYTES)fail('SKILL_HISTORY_INVALID');
      const receipt=JSON.parse(raw);
      if(receipt.name!==name||receipt.revision!==revision||receipt.owner!==digest(ownerId))
        fail('SKILL_HISTORY_FORBIDDEN',403);
      if(deps.getSource?.(name)!=='user'||existsSync(join(dir,name+'.bundle.json')))
        fail('SKILL_REVISION_CONFLICT',409);
      const allowed=(file:string)=>file===name+'.json'||file===name+'.meta.json'||HANDLER_FILE.test(file);
      if(!Array.isArray(receipt.files)||receipt.files.length<2||receipt.files.length>3||
        new Set(receipt.files.map(row=>row.file)).size!==receipt.files.length||
        !receipt.files.some(row=>row.file===name+'.json')||!receipt.files.some(row=>row.file===name+'.meta.json'))
        fail('SKILL_HISTORY_INVALID');
      const current=new Map<string,string>();
      for(const row of receipt.files){
        if(typeof row.file!=='string'||!allowed(row.file)||(row.before!==null&&typeof row.before!=='string')||typeof row.after!=='string')
          fail('SKILL_HISTORY_INVALID');
        const file=join(dir,row.file);
        if(!existsSync(file))fail('SKILL_REVISION_CONFLICT',409);
        const value=readFileSync(file,'utf8');
        if(digest(value)!==row.after)fail('SKILL_REVISION_CONFLICT',409);
        current.set(file,value);
      }
      for(const [file,hash] of Object.entries(receipt.preserved??{})){
        if(!HANDLER_FILE.test(file)||!existsSync(join(dir,file))||digest(readFileSync(join(dir,file),'utf8'))!==hash)
          fail('SKILL_REVISION_CONFLICT',409);
      }
      // An independently installed skill may have acquired a reference to a
      // handler since this receipt was made; never remove or restore that file.
      const affected=new Set([...receipt.files.map(row=>row.file),...Object.keys(receipt.preserved??{})].filter(file=>HANDLER_FILE.test(file)));
      for(const file of readdirSync(dir).filter(file=>file.endsWith('.json')&&!file.endsWith('.meta.json')&&!file.endsWith('.bundle.json')&&file!==name+'.json')){
        let other;
        try{other=JSON.parse(readFileSync(join(dir,file),'utf8'));}catch{fail('SKILL_CATALOG_UNREADABLE',409);}
        if([other.handler,other.compensate].some(h=>h?.type==='sandbox'&&affected.has(h.file)))fail('SKILL_HANDLER_CONFLICT',409);
      }
      const manifestRow=receipt.files.find(row=>row.file===name+'.json');
      const previousManifest=manifestRow.before===null?null:JSON.parse(manifestRow.before);
      if(previousManifest&&normalizeSkillManifest(previousManifest).name!==name)fail('SKILL_HISTORY_INVALID');
      const touched:string[]=[];
      try{
        for(const row of receipt.files){
          const file=join(dir,row.file);touched.push(file);
          if(row.before===null)rmSync(file,{force:true});else writeFileSync(file,row.before);
        }
        if(previousManifest)deps.register(previousManifest);
        else if(!deps.unregister(name))fail('SKILL_REVISION_CONFLICT',409);
      }catch(error){
        let failed=false;
        for(const file of touched.reverse())try{writeFileSync(file,current.get(file)!);}catch{failed=true;}
        if(failed)fail('SKILL_ROLLBACK_FAILED',500);
        throw error;
      }
      // A consumed receipt is no longer needed; if cleanup fails the exact
      // revision fence still prevents replay.
      try{rmSync(historyFile,{force:true});}catch{}
      return {name,restored:Boolean(previousManifest),version:readSkillVersion(dir,name)};
    }finally{writing=false;}
  }

  return Object.freeze({
    create,
    undo,
    nextVersion,
    readSkillVersion: (name: string) => readSkillVersion(deps.userSkillsDir, name),
    actionIdFor: (name: string, version: string) => `skill_create:${name}:${createHash('sha256').update(`${name}@${version}`).digest('hex').slice(0, 12)}`
  });
}

export type SkillAuthoringService = ReturnType<typeof createSkillAuthoringService>;
