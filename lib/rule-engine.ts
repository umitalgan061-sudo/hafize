// @ts-nocheck
// Rule engine for proactive behaviour: "bu dosya değişince testleri koş", "her sabah 09:00'de
// özet çıkar" gibi kalıpları tanımlar, olayları eşleştirir ve ajanı çalıştırır.
//
// Design notes:
// - Three trigger kinds: `cron` (clock time), `interval` (every N minutes since the last run,
//   at least 15) and `event` (a named signal with a payload).
// - A rule is a small, auditable record: id, ownerId, trigger, task, optional guard and a
//   cooldown. Cooldown prevents a noisy watcher from hammering the agent.
// - Execution is delegated to a caller-supplied runner, so this module stays free of agent,
//   telemetry and HTTP concerns and is fully unit-testable.
// - Nothing here can widen permissions: the runner receives the rule's task and is expected to
//   execute it under the owner's own agent policy, exactly like a scheduled task.
const NAME_PATTERN = /^[a-z][a-z0-9-]{2,63}$/;
const EVENT_PATTERN = /^[a-z][a-z0-9_.:-]{1,63}$/;
const MAX_RULES_PER_OWNER = 50;
const MAX_TASK_LENGTH = 4_000;
const DEFAULT_COOLDOWN_MS = 60_000;

export class RuleEngineError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 400) { super(code); this.name = 'RuleEngineError'; this.code = code; this.status = status }
}

function fail(code: string, status = 400): never {
  throw new RuleEngineError(code, status);
}

export type RuleTrigger =
  | { readonly kind: 'cron'; readonly expression: string }
  | { readonly kind: 'interval'; readonly everyMinutes: number }
  | { readonly kind: 'event'; readonly event: string; readonly path?: string };

export interface Rule {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly description: string;
  readonly trigger: RuleTrigger;
  readonly task: string;
  readonly agentId: string;
  readonly cooldownMs: number;
  readonly enabled: boolean;
  readonly createdAt: string;
  readonly lastFiredAt: string | null;
  readonly fireCount: number;
}

export interface RuleInput {
  readonly name: string;
  readonly description?: string;
  readonly trigger: RuleTrigger;
  readonly task: string;
  readonly agentId: string;
  readonly cooldownMs?: number;
}

export interface RuleRunContext {
  readonly rule: Rule;
  readonly reason: RuleFireReason;
  readonly payload?: Record<string, unknown>;
}

export type RuleFireReason = 'cron' | 'interval' | 'event';

export interface RuleStore {
  readonly load: () => readonly Rule[];
  readonly save: (rule: Rule) => void;
  readonly remove: (id: string) => void;
}

export interface RuleEngineDeps {
  readonly now?: () => Date;
  readonly newId?: () => string;
  /** Runs the rule's task. Must throw or return {ok:false} to signal failure. */
  readonly run: (context: RuleRunContext) => Promise<unknown>;
  /** Optional persistence: without it rules last only as long as the process. */
  readonly store?: RuleStore;
  /** Optional guard: return false to skip this firing (e.g. feature flags). */
  readonly guard?: (context: RuleRunContext) => boolean | Promise<boolean>;
  /** Wake catch-up for a server that sleeps (Render Free): see CRON_WAKE_* below. */
  readonly catchUp?: {
    /** How far back a missed run is still worth running (default 12 h, at most 24 h). */
    readonly windowMs?: number;
    /** Most catch-up runs per sweep; the rest run on the next sweeps (default 3). */
    readonly maxPerTick?: number;
    /** False until the backup restore merged lastFiredAt, so a wiped disk never repeats a run. */
    readonly ready?: () => boolean;
  };
}

/** Interval rules run at most every 15 minutes, so a rule cannot use up free model or
 * storage quotas by itself, and at least once a week. */
export const INTERVAL_MIN_MINUTES = 15;
export const INTERVAL_MAX_MINUTES = 7 * 24 * 60;

/** How many minutes a late timer may look back for a missed cron minute. */
export const CRON_CATCH_UP_MINUTES = 5;
/** After a wake (new process or a sweep gap longer than CRON_CATCH_UP_MINUTES) a rule's newest
 * missed run inside this window runs once; older misses are only reported. */
export const CRON_WAKE_WINDOW_MS = 12 * 60 * 60_000;
export const CRON_WAKE_MAX_WINDOW_MS = 24 * 60 * 60_000;
/** How far back a wake looks to report runs that fell outside the window. */
export const CRON_MISSED_LOOKBACK_MS = 3 * 24 * 60 * 60_000;

/** Parses a 5-field cron expression (minute hour day-of-month month day-of-week). */
export function parseCron(expression: string): { readonly minute: readonly number[]; readonly hour: readonly number[]; readonly dom: readonly number[]; readonly month: readonly number[]; readonly dow: readonly number[] } {
  const parts = String(expression || '').trim().split(/\s+/);
  if (parts.length !== 5) fail('INVALID_RULE_CRON');
  const field = (raw: string, min: number, max: number): number[] => {
    const values = new Set<number>();
    for (const chunk of raw.split(',')) {
      const piece = chunk.trim();
      if (!piece) fail('INVALID_RULE_CRON');
      const stepMatch = /^(\*|\d+-\d+)\/(\d+)$/.exec(piece);
      let base = piece;
      let step = 1;
      if (stepMatch) { base = stepMatch[1]; step = Number(stepMatch[2]); }
      if (step < 1 || step > max) fail('INVALID_RULE_CRON');
      const expand = (from: number, to: number) => { for (let v = from; v <= to; v += step) values.add(v); };
      if (base === '*') expand(min, max);
      else if (/^\d+$/.test(base)) { const v = Number(base); if (v < min || v > max) fail('INVALID_RULE_CRON'); if (!stepMatch) values.add(v); else expand(v, max); }
      else if (/^\d+-\d+$/.test(base)) { const [a, b] = base.split('-').map(Number); if (a < min || b > max || a > b) fail('INVALID_RULE_CRON'); expand(a, b); }
      else fail('INVALID_RULE_CRON');
    }
    if (!values.size) fail('INVALID_RULE_CRON');
    return [...values].sort((x, y) => x - y);
  };
  return {
    minute: field(parts[0], 0, 59),
    hour: field(parts[1], 0, 23),
    dom: field(parts[2], 1, 31),
    month: field(parts[3], 1, 12),
    dow: field(parts[4], 0, 7).map((v) => (v === 7 ? 0 : v))
  };
}

/** True when the given date matches the parsed cron schedule (minute granularity). */
export function cronMatches(parsed: ReturnType<typeof parseCron>, at: Date): boolean {
  return parsed.minute.includes(at.getMinutes())
    && parsed.hour.includes(at.getHours())
    && parsed.dom.includes(at.getDate())
    && parsed.month.includes(at.getMonth() + 1)
    && parsed.dow.includes(at.getDay());
}

/** Compiles a glob pattern into a RegExp (double star spans directories). */
export function globToRegExp(glob: string): RegExp {
  const source = String(glob || '')
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    // `src/**/*.ts` must also match `src/a.ts`: a double star before a slash may be empty.
    .replace(/\*\*\//g, '\u0001')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0001/g, '(?:.*/)?')
    .replace(/\u0000/g, '.*');
  return new RegExp(`^${source}$`);
}

function normalizeTrigger(value: unknown): RuleTrigger {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_RULE_TRIGGER');
  const trigger = value as Record<string, unknown>;
  if (trigger.kind === 'cron') {
    const expression = typeof trigger.expression === 'string' ? trigger.expression.trim() : '';
    if (!expression || expression.length > 120) fail('INVALID_RULE_CRON');
    parseCron(expression); // throws on malformed input
    return { kind: 'cron', expression };
  }
  if (trigger.kind === 'interval') {
    const minutes = Number(trigger.everyMinutes);
    if (!Number.isInteger(minutes) || minutes < INTERVAL_MIN_MINUTES || minutes > INTERVAL_MAX_MINUTES) fail('INVALID_RULE_INTERVAL');
    return { kind: 'interval', everyMinutes: minutes };
  }
  if (trigger.kind === 'event') {
    const event = typeof trigger.event === 'string' ? trigger.event.trim() : '';
    if (!EVENT_PATTERN.test(event)) fail('INVALID_RULE_EVENT');
    if (trigger.path === undefined || trigger.path === '') return { kind: 'event', event };
    const path = typeof trigger.path === 'string' ? trigger.path.trim().replace(/\\/g, '/') : '';
    if (!path || path.length > 200 || path.startsWith('/') || path.split('/').includes('..')) fail('INVALID_RULE_PATH');
    return { kind: 'event', event, path };
  }
  fail('INVALID_RULE_TRIGGER_KIND');
}

function normalizeCooldown(value: unknown): number {
  if (value === undefined) return DEFAULT_COOLDOWN_MS;
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms < 0 || ms > 24 * 60 * 60 * 1000) fail('INVALID_RULE_COOLDOWN');
  return Math.floor(ms);
}

export function createRuleEngine(deps: RuleEngineDeps) {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => `rule_${Math.random().toString(36).slice(2, 10)}`);
  const rules = new Map<string, Rule>();
  const compiled = new Map<string, ReturnType<typeof parseCron>>();
  const inFlight=new Set<string>();
  const persist = (rule: Rule) => { try { deps.store?.save(rule); } catch { fail('RULE_STORAGE_UNAVAILABLE',503); } };
  for (const stored of deps.store?.load() ?? []) {
    try {
      const trigger = normalizeTrigger(stored.trigger);
      const rule: Rule = Object.freeze({ ...stored, trigger });
      rules.set(rule.id, rule);
      if (trigger.kind === 'cron') compiled.set(rule.id, parseCron(trigger.expression));
    } catch { /* one damaged rule must not stop the others from loading */ }
  }

  function assertOwned(id: string, ownerId: string): Rule {
    const rule = rules.get(id);
    if (!rule || rule.ownerId !== ownerId) fail('RULE_NOT_FOUND', 404);
    return rule;
  }

  function create(ownerId: string, input: RuleInput): Rule {
    const owner = typeof ownerId === 'string' ? ownerId.trim() : '';
    if (!owner) fail('RULE_OWNER_REQUIRED');
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!NAME_PATTERN.test(name)) fail('INVALID_RULE_NAME');
    if ([...rules.values()].some((rule) => rule.ownerId === owner && rule.name === name)) fail('RULE_NAME_CONFLICT', 409);
    const task = typeof input?.task === 'string' ? input.task.trim() : '';
    if (!task || task.length > MAX_TASK_LENGTH) fail('INVALID_RULE_TASK');
    const agentId = typeof input?.agentId === 'string' ? input.agentId.trim() : '';
    if (!agentId || agentId.length > 120) fail('INVALID_RULE_AGENT');
    const trigger = normalizeTrigger(input?.trigger);
    const description = typeof input?.description === 'string' ? input.description.trim().slice(0, 300) : '';
    const cooldownMs = normalizeCooldown(input?.cooldownMs);
    const owned = [...rules.values()].filter((rule) => rule.ownerId === owner).length;
    if (owned >= MAX_RULES_PER_OWNER) fail('RULE_LIMIT_REACHED', 429);
    const rule: Rule = Object.freeze({
      id: newId(), ownerId: owner, name, description, trigger, task, agentId, cooldownMs,
      enabled: true, createdAt: now().toISOString(), lastFiredAt: null, fireCount: 0
    });
    persist(rule);
    rules.set(rule.id, rule);
    if (rule.trigger.kind === 'cron') compiled.set(rule.id, parseCron(rule.trigger.expression));
    return rule;
  }

  function list(ownerId: string): readonly Rule[] {
    const owner = typeof ownerId === 'string' ? ownerId.trim() : '';
    return Object.freeze([...rules.values()].filter((rule) => rule.ownerId === owner));
  }

  function remove(ownerId: string, id: string): Rule {
    const rule = assertOwned(String(id || '').trim(), ownerId);
    try { deps.store?.remove(rule.id); } catch { fail('RULE_STORAGE_UNAVAILABLE',503); }
    rules.delete(rule.id);
    compiled.delete(rule.id);
    return rule;
  }

  function setEnabled(ownerId: string, id: string, enabled: boolean): Rule {
    const rule = assertOwned(String(id || '').trim(), ownerId);
    const updated: Rule = Object.freeze({ ...rule, enabled: enabled === true });
    persist(updated);
    rules.set(updated.id, updated);
    return updated;
  }

  function cooling(rule: Rule, at: Date): boolean {
    if (!rule.lastFiredAt || rule.cooldownMs <= 0) return false;
    return at.getTime() - Date.parse(rule.lastFiredAt) < rule.cooldownMs;
  }

  async function fire(rule: Rule, reason: RuleFireReason, at: Date, payload?: Record<string, unknown>): Promise<{ readonly fired: boolean; readonly reason?: string }> {
    const current=rules.get(rule.id);
    if(!current||current!==rule)return {fired:false,reason:'rule_changed'};
    if(!current.enabled)return {fired:false,reason:'disabled'};
    if(cooling(current,at))return {fired:false,reason:'cooldown'};
    if(reason==='cron'&&current.lastFiredAt&&Math.floor(Date.parse(current.lastFiredAt)/60000)>=Math.floor(at.getTime()/60000))return {fired:false,reason:'already_fired'};
    if(reason==='interval'&&!intervalDue(current,at))return {fired:false,reason:'already_fired'};
    if(inFlight.has(rule.id))return {fired:false,reason:'busy'};
    // Lock before any await, including asynchronous guards.
    inFlight.add(rule.id);
    try{
      const context:RuleRunContext=Object.freeze({rule:current,reason,...(payload?{payload}:{})});
      if(deps.guard){let allowed=false;try{allowed=await deps.guard(context);}catch{}if(!allowed)return {fired:false,reason:'guard'};}
      // A user may have disabled/deleted the rule while a guard was pending.
      if(rules.get(rule.id)!==current)return {fired:false,reason:'rule_changed'};
      const fired:Rule=Object.freeze({...current,lastFiredAt:at.toISOString(),fireCount:current.fireCount+1});
      try{persist(fired);}catch{return {fired:false,reason:'RULE_STORAGE_UNAVAILABLE'};}
      rules.set(rule.id,fired);
      try{
        const result=await deps.run(context);
        if(result&&typeof result==='object'&&(result as {ok?:boolean}).ok===false)return {fired:false,reason:'RULE_RUN_FAILED'};
        return {fired:true};
      }catch(error){
        const code=(error as {code?:unknown})?.code;
        return {fired:false,reason:typeof code==='string'&&/^[A-Z][A-Z0-9_]{0,119}$/.test(code)?code:'RULE_RUN_FAILED'};
      }
    }finally{inFlight.delete(rule.id);}
  }

  /** An interval rule is due once everyMinutes have passed since its last run (or its creation).
   * After a long sleep it runs once, never once per missed interval. */
  function intervalDue(rule: Rule, at: Date): boolean {
    if (rule.trigger.kind !== 'interval') return false;
    const since = Date.parse(rule.lastFiredAt ?? rule.createdAt);
    if (!Number.isFinite(since)) return true;
    return at.getTime() - since >= rule.trigger.everyMinutes * 60_000;
  }

  // Minute index of the last sweep in this process; a timer that fires late (busy event loop,
  // throttled container) must not silently skip a cron minute. Catch-up is bounded so a long
  // sleep does not replay stale runs, and only the newest missed minute of a rule fires.
  let lastSweepMinute: number | null = null;
  // Wake catch-up: Render Free sleeps, so the process can miss hours of cron minutes. On the first
  // sweep of a process, and after any sweep gap longer than CRON_CATCH_UP_MINUTES, each cron rule
  // runs its newest missed minute once if it is inside the window and after its lastFiredAt
  // (dedupe), under the per-rule lock in fire(). Runs before the window are reported, not replayed.
  const windowMs = Math.min(Math.max(Number(deps.catchUp?.windowMs ?? CRON_WAKE_WINDOW_MS) || 0, 0), CRON_WAKE_MAX_WINDOW_MS);
  const maxPerTick = Math.min(Math.max(Math.floor(Number(deps.catchUp?.maxPerTick ?? 3)) || 1, 1), 10);
  let wakePending = Boolean(deps.catchUp);
  const reportedMissed = new Map<string, number>();
  const wakeStatus = { lastWakeAt: null as string | null, caughtUp: 0, missed: 0, pending: false, waitingForRestore: false };

  function newestMatch(parsed: ReturnType<typeof parseCron>, from: number, to: number): number | null {
    for (let m = to; m >= from; m -= 1) if (cronMatches(parsed, new Date(m * 60_000))) return m;
    return null;
  }

  async function wakeSweep(minute: number, results: Array<{ id: string; fired: boolean; reason?: string; catchUp?: boolean; missedAt?: string }>) {
    if (deps.catchUp?.ready && !deps.catchUp.ready()) { wakeStatus.waitingForRestore = true; return; }
    wakeStatus.waitingForRestore = false;
    const windowStart = minute - Math.floor(windowMs / 60_000);
    let budget = maxPerTick;
    let deferred = false;
    for (const rule of [...rules.values()]) {
      if (rule.trigger.kind !== 'cron' || !rule.enabled) continue;
      const parsed = compiled.get(rule.id);
      if (!parsed) continue;
      const created = Math.floor(Date.parse(rule.createdAt) / 60_000);
      const lastFired = rule.lastFiredAt ? Math.floor(Date.parse(rule.lastFiredAt) / 60_000) : null;
      const floor = Math.max(Number.isFinite(created) ? created : minute, lastFired !== null ? lastFired + 1 : -Infinity);
      // Minutes before `minute`: the current minute is the normal sweep's job.
      const due = newestMatch(parsed, Math.max(floor, windowStart), minute - 1);
      if (due !== null) {
        if (budget <= 0) { deferred = true; continue; }
        budget -= 1;
        const outcome = await fire(rule, 'cron', new Date(due * 60_000));
        if (outcome.fired) wakeStatus.caughtUp += 1;
        results.push({ id: rule.id, ...outcome, catchUp: true });
        continue;
      }
      // Report (once) a run that fell before the window, so it is not silently lost.
      const lookFrom = Math.max(floor, minute - Math.floor(CRON_MISSED_LOOKBACK_MS / 60_000));
      if (lookFrom < windowStart) {
        const missed = newestMatch(parsed, lookFrom, windowStart - 1);
        if (missed !== null && reportedMissed.get(rule.id) !== missed) {
          reportedMissed.set(rule.id, missed);
          wakeStatus.missed += 1;
          results.push({ id: rule.id, fired: false, reason: 'missed_outside_window', missedAt: new Date(missed * 60_000).toISOString() });
        }
      }
    }
    wakePending = deferred;
    wakeStatus.pending = deferred;
  }

  /** Time sweep: call on a timer (e.g. every minute) to run cron rules that are due. */
  async function tick(at: Date = now()): Promise<readonly { readonly id: string; readonly fired: boolean; readonly reason?: string; readonly catchUp?: boolean; readonly missedAt?: string }[]> {
    const results: Array<{ id: string; fired: boolean; reason?: string; catchUp?: boolean; missedAt?: string }> = [];
    const minute = Math.floor(at.getTime() / 60_000);
    if (deps.catchUp && lastSweepMinute !== null && minute - lastSweepMinute > CRON_CATCH_UP_MINUTES) wakePending = true;
    if (deps.catchUp && wakePending) {
      wakeStatus.lastWakeAt = at.toISOString();
      await wakeSweep(minute, results);
    }
    const from = lastSweepMinute === null || lastSweepMinute >= minute ? minute : Math.max(lastSweepMinute + 1, minute - CRON_CATCH_UP_MINUTES + 1);
    lastSweepMinute = Math.max(lastSweepMinute ?? minute, minute);
    // Interval rules wait for the backup restore like cron catch-up, so a wiped disk (lastFiredAt
    // lost) does not run every interval rule straight after a restart.
    const intervalReady = !deps.catchUp?.ready || deps.catchUp.ready();
    for (const rule of [...rules.values()]) {
      if (rule.trigger.kind !== 'interval' || !rule.enabled || !intervalReady || !intervalDue(rule, at)) continue;
      results.push({ id: rule.id, ...(await fire(rule, 'interval', at)) });
    }
    for (const rule of [...rules.values()]) {
      if (rule.trigger.kind !== 'cron') continue;
      const parsed = compiled.get(rule.id);
      if (!parsed) continue;
      const created = Math.floor(Date.parse(rule.createdAt) / 60_000);
      let due: Date | null = null;
      for (let m = minute; m >= from; m -= 1) {
        if (m < minute && Number.isFinite(created) && m < created) break;
        const candidate = m === minute ? at : new Date(m * 60_000);
        if (cronMatches(parsed, candidate)) { due = candidate; break; }
      }
      if (!due) continue;
      results.push({ id: rule.id, ...(await fire(rule, 'cron', due)) });
    }
    return Object.freeze(results);
  }

  /** Event path: matches by event name; an optional `match` predicate narrows by payload. */
  async function emit(event: string, payload?: Record<string, unknown>, at: Date = now()): Promise<readonly { readonly id: string; readonly fired: boolean; readonly reason?: string }[]> {
    const name = typeof event === 'string' ? event.trim() : '';
    if (!name) return Object.freeze([]);
    const results: Array<{ id: string; fired: boolean; reason?: string }> = [];
    for (const rule of [...rules.values()]) {
      // Disabled rules are reported (not skipped) so callers can show why nothing ran.
      if (rule.trigger.kind !== 'event' || rule.trigger.event !== name) continue;
      if (rule.trigger.path && !globToRegExp(rule.trigger.path).test(String(payload?.path ?? ''))) continue;
      results.push({ id: rule.id, ...(await fire(rule, 'event', at, payload)) });
    }
    return Object.freeze(results);
  }

  /** Every rule, for the encrypted backup snapshot. */
  function all(): readonly Rule[] { return Object.freeze([...rules.values()]); }
  /** Brings back a rule from this server's own authenticated backup after the database was lost.
   * Never overwrites an existing rule and applies the same validation and limits as create(). */
  function adopt(stored: unknown): boolean {
    if (!stored || typeof stored !== 'object') return false;
    const raw = stored as Partial<Rule>;
    if (typeof raw.id !== 'string' || !/^rule_[A-Za-z0-9_-]{1,40}$/.test(raw.id) || rules.has(raw.id)) return false;
    const owner = typeof raw.ownerId === 'string' ? raw.ownerId.trim() : '';
    if (!owner || owner.length > 200) return false;
    try {
      const name = typeof raw.name === 'string' ? raw.name.trim() : '';
      if (!NAME_PATTERN.test(name) || [...rules.values()].some((rule) => rule.ownerId === owner && rule.name === name)) return false;
      const task = typeof raw.task === 'string' ? raw.task.trim() : '';
      const agentId = typeof raw.agentId === 'string' ? raw.agentId.trim() : '';
      if (!task || task.length > MAX_TASK_LENGTH || !agentId || agentId.length > 120) return false;
      if ([...rules.values()].filter((rule) => rule.ownerId === owner).length >= MAX_RULES_PER_OWNER) return false;
      const trigger = normalizeTrigger(raw.trigger);
      const createdAt = typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt)) ? raw.createdAt : now().toISOString();
      const lastFiredAt = typeof raw.lastFiredAt === 'string' && !Number.isNaN(Date.parse(raw.lastFiredAt)) ? raw.lastFiredAt : null;
      const rule: Rule = Object.freeze({
        id: raw.id, ownerId: owner, name, description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 300) : '',
        trigger, task, agentId, cooldownMs: normalizeCooldown(raw.cooldownMs), enabled: raw.enabled !== false, createdAt, lastFiredAt,
        fireCount: Number.isSafeInteger(raw.fireCount) && Number(raw.fireCount) >= 0 ? Number(raw.fireCount) : 0
      });
      persist(rule);
      rules.set(rule.id, rule);
      if (trigger.kind === 'cron') compiled.set(rule.id, parseCron(trigger.expression));
      return true;
    } catch { return false; }
  }

  return Object.freeze({ create, list, remove, setEnabled, tick, emit, parseCron, cronMatches, globToRegExp, size: () => rules.size, all, adopt, wakeStatus: () => ({ ...wakeStatus }) });
}

export type RuleEngine = ReturnType<typeof createRuleEngine>;
