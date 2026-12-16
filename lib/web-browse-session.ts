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
export type BrowseStep = { readonly kind: 'click'; readonly text: string; readonly role?: 'link' | 'button' | 'tab' } | { readonly kind: 'scroll'; readonly dy: number } | { readonly kind: 'type'; readonly field: string; readonly value: string } | { readonly kind: 'select'; readonly field: string; readonly option: string };
export type StepStatus = 'done' | 'needs_approval' | 'declined' | 'denied' | 'not_found' | 'ambiguous' | 'failed' | 'skipped';
export interface StepReport { readonly index: number; readonly kind: BrowseStep['kind']; readonly label: string; readonly status: StepStatus; readonly code: string; readonly changed?: boolean; readonly url?: string }

export class BrowseInputError extends Error { readonly code: string; constructor(code: string) { super(code); this.code = code; } }

const ROLES = new Set(['link', 'button', 'tab']);
/** The text the user expects to see when the steps succeed, e.g. "Arama sonuçları". Checked on the final page, never guessed. */
export function parseBrowseExpectation(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const text = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!text || text.length > 200) throw new BrowseInputError('BROWSE_EXPECT_INVALID');
  return text;
}
/** Whether the final page shows the expected text. Matching ignores case and runs of whitespace. */
export function verifyExpectation(pageText: string, expected: string | null) {
  if (!expected) return null;
  const norm = (value: string) => value.replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');
  return { expected, found: norm(pageText).includes(norm(expected)) };
}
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
    if (value.kind === 'type') {
      const field = typeof value.field === 'string' ? value.field.replace(/\s+/g, ' ').trim() : '';
      const text = typeof value.value === 'string' ? value.value : '';
      if (!field || field.length > 120 || !text || text.length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new BrowseInputError('BROWSE_STEPS_INVALID');
      return { kind: 'type', field, value: text };
    }
    if (value.kind === 'select') {
      const field = typeof value.field === 'string' ? value.field.replace(/\s+/g, ' ').trim() : '';
      const option = typeof value.option === 'string' ? value.option.replace(/\s+/g, ' ').trim() : '';
      if (!field || field.length > 120 || !option || option.length > 200) throw new BrowseInputError('BROWSE_STEPS_INVALID');
      return { kind: 'select', field, option };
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
/** Page-side helper shared by every expression: the document, every OPEN shadow root and every
 * SAME-ORIGIN frame, at most six levels deep and 200 roots. Closed shadow roots and frames from
 * another origin are not entered (they cannot be read without bypassing the browser's isolation,
 * and the session's host check covers the top page only). */
export const DEEP_ROOTS = `const hafizeRoots = () => { const out = [document]; const walk = (root, depth) => { if (depth > 6) return; for (const node of root.querySelectorAll('*')) { if (out.length >= 200) return; if (node.shadowRoot) { out.push(node.shadowRoot); walk(node.shadowRoot, depth + 1); } if (node.tagName === 'IFRAME' || node.tagName === 'FRAME') { let doc = null; try { if (node.contentWindow && node.contentWindow.location.origin === location.origin) doc = node.contentDocument; } catch { doc = null; } if (doc && doc.documentElement) { out.push(doc); walk(doc, depth + 1); } } } }; walk(document, 0); return out; }; const hafizeAll = (selector) => hafizeRoots().flatMap((root) => [...root.querySelectorAll(selector)]); const hafizeMarked = (nonce) => hafizeAll('[data-hafize-step=' + JSON.stringify(nonce) + ']')[0] || null;`;
/** Fixed expression; the only inputs are JSON literals. It marks the single match and reports what it is. */
export function locateExpression(text: string, role: string | undefined, nonce: string): string {
  const selector = role ? SELECTORS[role] : Object.values(SELECTORS).join(',');
  return `(() => {
  ${DEEP_ROOTS}
  const want = ${JSON.stringify(text)}.toLocaleLowerCase('tr');
  const name = (el) => String(el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('value') || '').replace(/\\s+/g, ' ').trim();
  const visible = (el) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0; };
  const hits = hafizeAll(${JSON.stringify(selector)}).filter(visible).filter((el) => name(el).toLocaleLowerCase('tr') === want);
  if (hits.length !== 1) return { found: hits.length };
  const el = hits[0];
  el.setAttribute('data-hafize-step', ${JSON.stringify(nonce)});
  const tag = el.tagName.toLowerCase();
  const inputType = tag === 'button' ? String(el.getAttribute('type') || (el.form ? 'submit' : 'button')).toLowerCase() : String(el.getAttribute('type') || '').toLowerCase();
  const role = tag === 'a' ? 'link' : (el.getAttribute('role') || (tag === 'summary' ? 'button' : tag === 'input' ? 'button' : tag));
  return { found: 1, tag, inputType, role, name: name(el).slice(0, 200), href: tag === 'a' ? String(el.href || '') : '', download: tag === 'a' && el.hasAttribute('download') };
})()`;
}
const FIELD_SELECTOR = 'textarea,input:not([type]),input[type="text"],input[type="search"],input[type="email"],input[type="url"],input[type="tel"],input[type="number"],input[type="password"]';
/** Finds one visible text field by its label, aria-label, placeholder or name. Its value is never read. */
export function locateFieldExpression(label: string, nonce: string): string {
  return `(() => {
  ${DEEP_ROOTS}
  const want = ${JSON.stringify(label)}.toLocaleLowerCase('tr');
  const clean = (value) => String(value || '').replace(/\\s+/g, ' ').trim();
  const labelOf = (el) => { const byFor = el.id ? el.getRootNode().querySelector('label[for="' + CSS.escape(el.id) + '"]') : null; const host = byFor || el.closest('label'); return clean(host && (host.innerText || host.textContent)); };
  const names = (el) => [labelOf(el), el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('name')].map(clean).filter(Boolean);
  const visible = (el) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 && !el.disabled && !el.readOnly; };
  const hits = hafizeAll(${JSON.stringify(FIELD_SELECTOR)}).filter(visible).filter((el) => names(el).some((name) => name.toLocaleLowerCase('tr') === want));
  if (hits.length !== 1) return { found: hits.length };
  const el = hits[0];
  el.setAttribute('data-hafize-step', ${JSON.stringify(nonce)});
  return { found: 1, tag: el.tagName.toLowerCase(), inputType: String(el.getAttribute('type') || (el.tagName === 'TEXTAREA' ? 'textarea' : 'text')).toLowerCase(), autocomplete: clean(el.getAttribute('autocomplete')), fieldName: clean(el.getAttribute('name')).slice(0, 120), name: names(el).join(' ').slice(0, 300) };
})()`;
}
/** Finds one visible, enabled, single-choice drop-down (<select>) by its label, aria-label or name. */
export function locateSelectExpression(label: string, nonce: string): string {
  return `(() => {
  ${DEEP_ROOTS}
  const want = ${JSON.stringify(label)}.toLocaleLowerCase('tr');
  const clean = (value) => String(value || '').replace(/\\s+/g, ' ').trim();
  const labelOf = (el) => { const byFor = el.id ? el.getRootNode().querySelector('label[for="' + CSS.escape(el.id) + '"]') : null; const host = byFor || el.closest('label'); if (!host) return ''; const copy = host.cloneNode(true); for (const inner of copy.querySelectorAll('select')) inner.remove(); return clean(copy.innerText || copy.textContent); };
  const names = (el) => [labelOf(el), el.getAttribute('aria-label'), el.getAttribute('name')].map(clean).filter(Boolean);
  const visible = (el) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 && !el.disabled && !el.multiple; };
  const hits = hafizeAll('select').filter(visible).filter((el) => names(el).some((name) => name.toLocaleLowerCase('tr') === want));
  if (hits.length !== 1) return { found: hits.length };
  const el = hits[0];
  el.setAttribute('data-hafize-step', ${JSON.stringify(nonce)});
  return { found: 1, tag: 'select', inputType: 'select-one', autocomplete: clean(el.getAttribute('autocomplete')), fieldName: clean(el.getAttribute('name')).slice(0, 120), name: names(el).join(' ').slice(0, 300) };
})()`;
}
/** Picks the one enabled option whose visible text matches, the way a user's choice does, so the
 * page's own change listeners run. Answers 'chosen', 'not_found' or 'ambiguous'; never guesses. */
export function chooseExpression(nonce: string, option: string): string {
  return `(() => { ${DEEP_ROOTS} const el = hafizeMarked(${JSON.stringify(nonce)}); if (!el) return 'not_found'; el.removeAttribute('data-hafize-step'); const want = ${JSON.stringify(option)}.toLocaleLowerCase('tr'); const text = (o) => String(o.label || o.text || '').replace(/\\s+/g, ' ').trim().toLocaleLowerCase('tr'); const hits = Array.from(el.options).filter((o) => !o.disabled && text(o) === want); if (hits.length === 0) return 'not_found'; if (hits.length > 1) return 'ambiguous'; const view = el.ownerDocument.defaultView || window; el.focus(); Object.getOwnPropertyDescriptor(view.HTMLSelectElement.prototype, 'selectedIndex').set.call(el, hits[0].index); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return el.selectedIndex === hits[0].index ? 'chosen' : 'not_found'; })()`;
}
/** Sets the marked field the way a user's typing does, so the page's own listeners see it. */
export function fillExpression(nonce: string, value: string): string {
  return `(() => { ${DEEP_ROOTS} const el = hafizeMarked(${JSON.stringify(nonce)}); if (!el) return false; el.removeAttribute('data-hafize-step'); const view = el.ownerDocument.defaultView || window; const proto = el.tagName === 'TEXTAREA' ? view.HTMLTextAreaElement.prototype : view.HTMLInputElement.prototype; el.focus(); Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value === ${JSON.stringify(value)}; })()`;
}
export function unmarkExpression(nonce: string): string {
  return `(() => { ${DEEP_ROOTS} const el = hafizeMarked(${JSON.stringify(nonce)}); if (el) el.removeAttribute('data-hafize-step'); return true; })()`;
}
/** Clicks the marked element. A link or form that would open a new tab is kept in this tab, so the
 * session (and its host check) follows the result instead of losing it to a tab it cannot see. */
export function clickExpression(nonce: string): string {
  return `(() => { ${DEEP_ROOTS} const el = hafizeMarked(${JSON.stringify(nonce)}); if (!el) return false; el.removeAttribute('data-hafize-step'); const keep = (node) => { if (node && node.getAttribute && node.hasAttribute('target') && node.getAttribute('target') !== '_self') node.setAttribute('target', '_self'); }; keep(el.closest('a')); keep(el.form || el.closest('form')); el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`;
}
// Page text includes open shadow roots and same-origin frames, so a result rendered there can be verified.
export const STATE_EXPRESSION = `(() => { ${DEEP_ROOTS} const parts = hafizeRoots().map((root) => root === document ? (document.body ? document.body.innerText : '') : root.nodeType === 9 ? (root.body ? root.body.innerText : '') : Array.from(root.children).map((child) => child.innerText || child.textContent || '').join(' ')); return { url: location.href, title: document.title, ready: document.readyState, scrollY: Math.round(window.scrollY), text: parts.join('\\n').slice(0, 60000) }; })()`;

type PageState = { url: string; title: string; ready: string; scrollY: number; text: string };
function fingerprint(text: string) { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16) + ':' + text.length; }
const strip = (value: string) => { try { const u = new URL(value); u.search = ''; u.hash = ''; u.username = ''; u.password = ''; return u.href; } catch { return ''; } };

/** What the user is shown before a step the policy marks "approve" runs: the site, the page's own label for the button, and every value typed in this session. */
export interface BrowseApprovalRequest { readonly host: string; readonly label: string; readonly typed: readonly { field: string; value: string }[] }
export async function runBrowseSteps(page: PageSession, steps: readonly BrowseStep[], { startUrl, approve, expect: expected = null, sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)), nonce = () => crypto.randomUUID() }: { readonly startUrl: URL; readonly approve?: (request: BrowseApprovalRequest) => Promise<boolean>; readonly expect?: string | null; readonly sleep?: (ms: number) => Promise<void>; readonly nonce?: () => string }) {
  // The host list comes from the address the user gave, never from the page.
  const policy = createBrowserAgentPolicy({ allowedHosts: [startUrl.hostname], maxPerMinute: 20, maxPerSession: MAX_BROWSE_STEPS });
  const read = async (): Promise<PageState> => {
    const raw = await page.evaluate<Partial<PageState>>(STATE_EXPRESSION).catch(() => ({} as Partial<PageState>));
    return { url: String(raw.url || ''), title: String(raw.title || ''), ready: String(raw.ready || ''), scrollY: Number(raw.scrollY) || 0, text: String(raw.text || '') };
  };
  const settle = async () => { await sleep(1200); for (let i = 0; i < 8; i++) { const state = await read(); if (state.ready === 'complete') return state; await sleep(500); } return read(); };
  const reports: StepReport[] = [];
  const emptyState=():PageState=>({url:'',title:'',ready:'',scrollY:0,text:''});
  const permitted=(value:PageState)=>Boolean(allowedUrl(value.url,policy.hosts));
  let state = await read();
  let stopped: string | null = permitted(state)?null:'BROWSER_TARGET_CHANGED';
  if(stopped)state=emptyState();
  let approvedSubmits = 0;
  const typed: { field: string; value: string }[] = [];
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index]!;
    const label = step.kind === 'click' ? step.text : step.kind === 'type' || step.kind === 'select' ? step.field : `${step.dy > 0 ? 'aşağı' : 'yukarı'} ${Math.abs(step.dy)}px`;
    if (stopped) { reports.push({ index, kind: step.kind, label, status: 'skipped', code: stopped }); continue; }
    state=await read();
    if(!permitted(state)){stopped='BROWSER_TARGET_CHANGED';state=emptyState();reports.push({index,kind:step.kind,label,status:'denied',code:stopped});continue;}
    if (step.kind === 'scroll') {
      const decision = policy.decide({ kind: 'scroll', dy: step.dy });
      if (decision.verdict !== 'allow') { reports.push({ index, kind: 'scroll', label, status: 'denied', code: decision.code }); stopped = decision.code; continue; }
      policy.record();
      try{await page.evaluate(`window.scrollBy(0, ${Math.trunc(step.dy)})`);}catch{stopped='BROWSE_STEP_FAILED';reports.push({index,kind:'scroll',label,status:'failed',code:stopped});continue;}
      await sleep(600);
      const after = await read();
      if(!permitted(after)){stopped='BROWSER_TARGET_CHANGED';state=emptyState();reports.push({index,kind:'scroll',label,status:'failed',code:stopped});continue;}
      reports.push({ index, kind: 'scroll', label, status: 'done', code: 'OK', changed: after.scrollY !== state.scrollY || fingerprint(after.text) !== fingerprint(state.text), url: strip(after.url) });
      state = after;
      continue;
    }
    const mark = nonce().replace(/[^a-f0-9-]/gi, '').slice(0, 36) || 'step';
    if (step.kind === 'select') {
      type Field = { found?: number; tag?: string; inputType?: string; autocomplete?: string; fieldName?: string; name?: string };
      const field: Field = await page.evaluate<Field>(locateSelectExpression(step.field, mark)).catch((): Field => ({ found: -1 }));
      if (field.found === 0) { reports.push({ index, kind: 'select', label, status: 'not_found', code: 'BROWSE_ELEMENT_NOT_FOUND' }); stopped = 'BROWSE_ELEMENT_NOT_FOUND'; continue; }
      if ((field.found ?? 0) > 1) { reports.push({ index, kind: 'select', label, status: 'ambiguous', code: 'BROWSE_ELEMENT_AMBIGUOUS' }); stopped = 'BROWSE_ELEMENT_AMBIGUOUS'; continue; }
      if (field.found !== 1) { reports.push({ index, kind: 'select', label, status: 'failed', code: 'BROWSE_STEP_FAILED' }); stopped = 'BROWSE_STEP_FAILED'; continue; }
      // Card expiry, identity and similar drop-downs are refused by the same rule as text fields.
      const decision = policy.decide({ kind: 'select', target: { role: 'combobox', name: String(field.name || ''), tag: 'select', inputType: 'select-one', autocomplete: String(field.autocomplete || ''), fieldName: String(field.fieldName || '') }, value: step.option });
      if (decision.verdict !== 'allow') { await page.evaluate(unmarkExpression(mark)).catch(() => null); reports.push({ index, kind: 'select', label, status: 'denied', code: decision.code }); stopped = decision.code; continue; }
      policy.record();
      const chosen = await page.evaluate<string>(chooseExpression(mark, step.option)).catch(() => 'failed');
      if (chosen !== 'chosen') { const code = chosen === 'not_found' ? 'BROWSE_OPTION_NOT_FOUND' : chosen === 'ambiguous' ? 'BROWSE_ELEMENT_AMBIGUOUS' : 'BROWSE_STEP_FAILED'; reports.push({ index, kind: 'select', label, status: chosen === 'not_found' ? 'not_found' : chosen === 'ambiguous' ? 'ambiguous' : 'failed', code }); stopped = code; continue; }
      // A drop-down may navigate on change; settle and re-check the host like a click.
      const after = await settle();
      if(!permitted(after)){stopped='BROWSER_TARGET_CHANGED';state=emptyState();reports.push({index,kind:'select',label,status:'failed',code:stopped});continue;}
      reports.push({ index, kind: 'select', label, status: 'done', code: 'OK', changed: fingerprint(after.text) !== fingerprint(state.text) || after.url !== state.url, url: strip(after.url) });
      state = after;
      typed.push({ field: label, value: step.option });
      continue;
    }
    if (step.kind === 'type') {
      type Field = { found?: number; tag?: string; inputType?: string; autocomplete?: string; fieldName?: string; name?: string };
      const field: Field = await page.evaluate<Field>(locateFieldExpression(step.field, mark)).catch((): Field => ({ found: -1 }));
      if (field.found === 0) { reports.push({ index, kind: 'type', label, status: 'not_found', code: 'BROWSE_ELEMENT_NOT_FOUND' }); stopped = 'BROWSE_ELEMENT_NOT_FOUND'; continue; }
      if ((field.found ?? 0) > 1) { reports.push({ index, kind: 'type', label, status: 'ambiguous', code: 'BROWSE_ELEMENT_AMBIGUOUS' }); stopped = 'BROWSE_ELEMENT_AMBIGUOUS'; continue; }
      if (field.found !== 1) { reports.push({ index, kind: 'type', label, status: 'failed', code: 'BROWSE_STEP_FAILED' }); stopped = 'BROWSE_STEP_FAILED'; continue; }
      // Password, card, one-time-code and identity fields are refused by the policy before anything is typed.
      const decision = policy.decide({ kind: 'type', target: { role: 'textbox', name: String(field.name || ''), tag: String(field.tag || ''), inputType: String(field.inputType || ''), autocomplete: String(field.autocomplete || ''), fieldName: String(field.fieldName || '') }, text: step.value });
      if (decision.verdict !== 'allow') { await page.evaluate(unmarkExpression(mark)).catch(() => null); reports.push({ index, kind: 'type', label, status: 'denied', code: decision.code }); stopped = decision.code; continue; }
      policy.record();
      const filled = await page.evaluate<boolean>(fillExpression(mark, step.value)).catch(() => false);
      if (filled !== true) { reports.push({ index, kind: 'type', label, status: 'failed', code: 'BROWSE_STEP_FAILED' }); stopped = 'BROWSE_STEP_FAILED'; continue; }
      const after=await read();
      if(!permitted(after)){stopped='BROWSER_TARGET_CHANGED';state=emptyState();reports.push({index,kind:'type',label,status:'failed',code:stopped});continue;}
      state=after;
      typed.push({ field: label, value: step.value });
      reports.push({ index, kind: 'type', label, status: 'done', code: 'OK', changed: true, url: strip(state.url) });
      continue;
    }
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
    if (decision.verdict !== 'deny' && found.href && !found.href.startsWith('#') && !allowedUrl(found.href, policy.hosts)) decision = { verdict: 'deny', code: 'BROWSER_HOST_NOT_ALLOWED' };
    if (decision.verdict === 'approve') {
      // Downloads and uploads are never run here. One consequential click per session may run, and only on the user's own yes.
      const askable = action.kind === 'click' && decision.code === 'BROWSER_ACTION_NEEDS_APPROVAL' && approvedSubmits === 0 && typeof approve === 'function';
      const yes = askable ? await approve!({ host: startUrl.hostname, label: target.name || label, typed: typed.map((entry) => ({ ...entry })) }).catch(() => false) : false;
      if (!yes) {
        await page.evaluate(unmarkExpression(mark)).catch(() => null);
        reports.push({ index, kind: 'click', label, status: askable ? 'declined' : 'needs_approval', code: askable ? 'BROWSER_ACTION_DECLINED' : decision.code });
        stopped = askable ? 'BROWSER_ACTION_DECLINED' : decision.code;
        continue;
      }
      // The approval applies only to the exact observed page and element, not a
      // later redirect or a different button that appeared while waiting.
      const current=await read();
      if(!permitted(current)||current.url!==state.url){
        stopped='BROWSER_TARGET_CHANGED';state=emptyState();reports.push({index,kind:'click',label,status:'denied',code:stopped});continue;
      }
      await page.evaluate(unmarkExpression(mark)).catch(()=>null);
      const confirmed:Located=await page.evaluate<Located>(locateExpression(step.text,step.role,mark)).catch(():Located=>({found:-1}));
      if(confirmed.found!==1||confirmed.name!==found.name||confirmed.tag!==found.tag||confirmed.role!==found.role||confirmed.inputType!==found.inputType||confirmed.href!==found.href||confirmed.download!==found.download){
        await page.evaluate(unmarkExpression(mark)).catch(()=>null);stopped='BROWSER_APPROVAL_TARGET_CHANGED';reports.push({index,kind:'click',label,status:'denied',code:stopped});continue;
      }
      approvedSubmits += 1;
      decision = { verdict: 'allow', code: 'APPROVED' };
    }
    if (decision.verdict === 'deny') { await page.evaluate(unmarkExpression(mark)).catch(()=>null);reports.push({ index, kind: 'click', label, status: 'denied', code: decision.code }); stopped = decision.code; continue; }
    policy.record();
    const clicked = await page.evaluate<boolean>(clickExpression(mark)).catch(() => false);
    if (clicked !== true) { reports.push({ index, kind: 'click', label, status: 'failed', code: 'BROWSE_STEP_FAILED' }); stopped = 'BROWSE_STEP_FAILED'; continue; }
    const after = await settle();
    if (!permitted(after)) {
      reports.push({ index, kind: 'click', label, status: 'failed', code: 'BROWSER_TARGET_CHANGED' });
      stopped = 'BROWSER_TARGET_CHANGED';
      state = emptyState();
      continue;
    }
    reports.push({ index, kind: 'click', label, status: 'done', code: decision.code === 'APPROVED' ? 'APPROVED' : 'OK', changed: strip(after.url) !== strip(state.url) || fingerprint(after.text) !== fingerprint(state.text), url: strip(after.url) });
    state = after;
  }
  // A delayed redirect can occur even after the last step. Never return text
  // or a URL from a page outside the authorized host boundary.
  if(stopped!=='BROWSER_TARGET_CHANGED'){
    const finalState=await read();
    if(!permitted(finalState)){stopped='BROWSER_TARGET_CHANGED';state=emptyState();}else state=finalState;
  }
  // A client-rendered result may appear after document.readyState becomes complete.
  // Poll only the page state. A click or submission must never be replayed here.
  if (expected && !stopped && reports.length && reports.every(step => step.status === 'done')) {
    for (let attempt = 0; attempt < 4 && !verifyExpectation(state.text, expected)?.found; attempt++) {
      await sleep(300);
      const next = await read();
      if (!permitted(next)) { stopped = 'BROWSER_TARGET_CHANGED'; state = emptyState(); break; }
      state = next;
    }
  }
  const text = redactPlaintextCredentials(state.text.replace(/\n{3,}/g, '\n\n').trim());
  return {
    url: strip(state.url),
    title: redactPlaintextCredentials(state.title).slice(0, 300),
    content: text.slice(0, 12_000),
    truncated: text.length > 12_000,
    steps: reports,
    completed: reports.filter((step) => step.status === 'done').length,
    // Checked against the page actually shown at the end (empty when the session left the allowed host).
    ...(expected ? { verification: verifyExpectation(stopped || reports.some(step => step.status !== 'done') ? '' : state.text, expected) } : {}),
    ...(stopped ? { stoppedBecause: stopped } : {})
  };
}
