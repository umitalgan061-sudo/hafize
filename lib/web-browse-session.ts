// Read-only, multi-step browsing for the web_page_browse agent tool.
// It runs in Hafize's anonymous server browser: no user cookies or sign-ins exist there, so a
// click can never act in the user's name. Every step goes through the browser agent policy
// first; a step the policy marks "approve" (submit, purchase, delete, upload, download…) is not
// run here at all, and a step whose page leaves the starting host stops the session. After each
// step the tool reads the page again, so "changed" reports what the browser showed, never a guess.
import { createBrowserAgentPolicy, allowedUrl, type BrowserAction } from './browser-agent-policy.ts';
import type { PageSession } from './headless-browser.ts';
import { redactPlaintextCredentials } from './plaintext-credential-policy.ts';

export const MAX_BROWSE_STEPS = 6;
export type BrowseStep = { readonly kind: 'click'; readonly text: string; readonly role?: 'link' | 'button' | 'tab' } | { readonly kind: 'scroll'; readonly dy: number };
export type StepStatus = 'done' | 'needs_approval' | 'denied' | 'not_found' | 'ambiguous' | 'failed' | 'skipped';
export interface StepReport { readonly index: number; readonly kind: BrowseStep['kind']; readonly label: string; readonly status: StepStatus; readonly code: string; readonly changed?: boolean; readonly url?: string }

export class BrowseInputError extends Error { readonly code: string; constructor(code: string) { super(code); this.code = code; } }

const ROLES = new Set(['link', 'button', 'tab']);
export function parseBrowseSteps(raw: unknown): BrowseStep[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_BROWSE_STEPS) throw new BrowseInputError('BROWSE_STEPS_INVALID');
  return raw.map((step): BrowseStep => {
    const value = step && typeof step === 'object' ? step as Record<string, unknown> : {};
    if (value.kind === 'scroll') {
      const dy = Number(value.dy);
      if (!Number.isFinite(dy) || Math.abs(dy) > 5000 || dy === 0) throw new BrowseInputError('BROWSE_STEPS_INVALID');
      return { kind: 'scroll', dy: Math.trunc(dy) };
    }
    if (value.kind === 'click') {
      const text = typeof value.text === 'string' ? value.text.replace(/\s+/g, ' ').trim() : '';
      if (!text || text.length > 120) throw new BrowseInputError('BROWSE_STEPS_INVALID');
      if (value.role !== undefined && !ROLES.has(String(value.role))) throw new BrowseInputError('BROWSE_STEPS_INVALID');
      return { kind: 'click', text, ...(value.role ? { role: value.role as 'link' | 'button' | 'tab' } : {}) };
    }
    throw new BrowseInputError('BROWSE_STEPS_INVALID');
  });
}

const SELECTORS: Record<string, string> = {
  link: 'a[href]',
  button: 'button,[role="button"],input[type="submit"],input[type="button"],summary',
  tab: '[role="tab"]'
};
/** Fixed expression; the only inputs are JSON literals. It marks the single match and reports what it is. */
export function locateExpression(text: string, role: string | undefined, nonce: string): string {
  const selector = role ? SELECTORS[role] : Object.values(SELECTORS).join(',');
  return `(() => {
  const want = ${JSON.stringify(text)}.toLocaleLowerCase('tr');
  const name = (el) => String(el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('value') || '').replace(/\\s+/g, ' ').trim();
  const visible = (el) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0; };
  const hits = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(visible).filter((el) => name(el).toLocaleLowerCase('tr') === want);
  if (hits.length !== 1) return { found: hits.length };
  const el = hits[0];
  el.setAttribute('data-hafize-step', ${JSON.stringify(nonce)});
  const tag = el.tagName.toLowerCase();
  const inputType = tag === 'button' ? String(el.getAttribute('type') || (el.form ? 'submit' : 'button')).toLowerCase() : String(el.getAttribute('type') || '').toLowerCase();
  const role = tag === 'a' ? 'link' : (el.getAttribute('role') || (tag === 'summary' ? 'button' : tag === 'input' ? 'button' : tag));
  return { found: 1, tag, inputType, role, name: name(el).slice(0, 200), href: tag === 'a' ? String(el.href || '') : '', download: tag === 'a' && el.hasAttribute('download') };
})()`;
}
export function clickExpression(nonce: string): string {
  return `(() => { const el = document.querySelector('[data-hafize-step=' + JSON.stringify(${JSON.stringify(nonce)}) + ']'); if (!el) return false; el.removeAttribute('data-hafize-step'); el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`;
}
export const STATE_EXPRESSION = `(() => ({ url: location.href, title: document.title, ready: document.readyState, scrollY: Math.round(window.scrollY), text: (document.body ? document.body.innerText : '').slice(0, 60000) }))()`;

type PageState = { url: string; title: string; ready: string; scrollY: number; text: string };
function fingerprint(text: string) { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16) + ':' + text.length; }
const strip = (value: string) => { try { const u = new URL(value); u.search = ''; u.hash = ''; u.username = ''; u.password = ''; return u.href; } catch { return ''; } };

export async function runBrowseSteps(page: PageSession, steps: readonly BrowseStep[], { startUrl, sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)), nonce = () => crypto.randomUUID() }: { readonly startUrl: URL; readonly sleep?: (ms: number) => Promise<void>; readonly nonce?: () => string }) {
  // The host list comes from the address the user gave, never from the page.
  const policy = createBrowserAgentPolicy({ allowedHosts: [startUrl.hostname], maxPerMinute: 20, maxPerSession: MAX_BROWSE_STEPS });
  const read = async (): Promise<PageState> => {
    const raw = await page.evaluate<Partial<PageState>>(STATE_EXPRESSION).catch(() => ({} as Partial<PageState>));
    return { url: String(raw.url || ''), title: String(raw.title || ''), ready: String(raw.ready || ''), scrollY: Number(raw.scrollY) || 0, text: String(raw.text || '') };
  };
  const settle = async () => { await sleep(1200); for (let i = 0; i < 8; i++) { const state = await read(); if (state.ready === 'complete') return state; await sleep(500); } return read(); };
  const reports: StepReport[] = [];
  let state = await read();
  let stopped: string | null = null;
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index]!;
    const label = step.kind === 'click' ? step.text : `${step.dy > 0 ? 'aşağı' : 'yukarı'} ${Math.abs(step.dy)}px`;
    if (stopped) { reports.push({ index, kind: step.kind, label, status: 'skipped', code: stopped }); continue; }
    if (step.kind === 'scroll') {
      const decision = policy.decide({ kind: 'scroll', dy: step.dy });
      if (decision.verdict !== 'allow') { reports.push({ index, kind: 'scroll', label, status: 'denied', code: decision.code }); stopped = decision.code; continue; }
      policy.record();
      await page.evaluate(`window.scrollBy(0, ${Math.trunc(step.dy)})`).catch(() => null);
      await sleep(600);
      const after = await read();
      reports.push({ index, kind: 'scroll', label, status: 'done', code: 'OK', changed: after.scrollY !== state.scrollY || fingerprint(after.text) !== fingerprint(state.text), url: strip(after.url) });
      state = after;
      continue;
    }
    const mark = nonce().replace(/[^a-f0-9-]/gi, '').slice(0, 36) || 'step';
    type Located = { found?: number; tag?: string; inputType?: string; role?: string; name?: string; href?: string; download?: boolean };
    const found: Located = await page.evaluate<Located>(locateExpression(step.text, step.role, mark)).catch((): Located => ({ found: -1 }));
    if (found.found === 0) { reports.push({ index, kind: 'click', label, status: 'not_found', code: 'BROWSE_ELEMENT_NOT_FOUND' }); stopped = 'BROWSE_ELEMENT_NOT_FOUND'; continue; }
    if ((found.found ?? 0) > 1) { reports.push({ index, kind: 'click', label, status: 'ambiguous', code: 'BROWSE_ELEMENT_AMBIGUOUS' }); stopped = 'BROWSE_ELEMENT_AMBIGUOUS'; continue; }
    if (found.found !== 1) { reports.push({ index, kind: 'click', label, status: 'failed', code: 'BROWSE_STEP_FAILED' }); stopped = 'BROWSE_STEP_FAILED'; continue; }
    const target = { role: String(found.role || ''), name: String(found.name || ''), tag: String(found.tag || ''), inputType: String(found.inputType || '') };
    let action: BrowserAction = { kind: 'click', target };
    if (found.download) action = { kind: 'download', url: String(found.href || '') };
    let decision = policy.decide(action);
    // A link may only lead somewhere the session is already allowed to go.
    if (decision.verdict === 'allow' && found.href && !/^javascript:/i.test(found.href) && !found.href.startsWith('#') && !allowedUrl(found.href.split('#')[0]!, policy.hosts)) decision = { verdict: 'deny', code: 'BROWSER_HOST_NOT_ALLOWED' };
    if (decision.verdict === 'approve') { reports.push({ index, kind: 'click', label, status: 'needs_approval', code: decision.code }); stopped = decision.code; continue; }
    if (decision.verdict === 'deny') { reports.push({ index, kind: 'click', label, status: 'denied', code: decision.code }); stopped = decision.code; continue; }
    policy.record();
    const clicked = await page.evaluate<boolean>(clickExpression(mark)).catch(() => false);
    if (clicked !== true) { reports.push({ index, kind: 'click', label, status: 'failed', code: 'BROWSE_STEP_FAILED' }); stopped = 'BROWSE_STEP_FAILED'; continue; }
    const after = await settle();
    const host = (() => { try { return new URL(after.url); } catch { return null; } })();
    if (!host || !allowedUrl(host.origin + host.pathname, policy.hosts)) {
      reports.push({ index, kind: 'click', label, status: 'failed', code: 'BROWSER_TARGET_CHANGED' });
      stopped = 'BROWSER_TARGET_CHANGED';
      state = { url: '', title: '', ready: '', scrollY: 0, text: '' };
      continue;
    }
    reports.push({ index, kind: 'click', label, status: 'done', code: 'OK', changed: strip(after.url) !== strip(state.url) || fingerprint(after.text) !== fingerprint(state.text), url: strip(after.url) });
    state = after;
  }
  const text = redactPlaintextCredentials(state.text.replace(/\n{3,}/g, '\n\n').trim());
  return {
    url: strip(state.url),
    title: redactPlaintextCredentials(state.title).slice(0, 300),
    content: text.slice(0, 12_000),
    truncated: text.length > 12_000,
    steps: reports,
    completed: reports.filter((step) => step.status === 'done').length,
    ...(stopped ? { stoppedBecause: stopped } : {})
  };
}
