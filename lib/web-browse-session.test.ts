import { describe, expect, it } from 'vitest';
import { parseBrowseSteps, runBrowseSteps, STATE_EXPRESSION } from './web-browse-session.ts';
import type { PageSession } from './headless-browser.ts';

type Element = { text: string; tag: string; inputType?: string; role?: string; href?: string; download?: boolean; onClick?: () => void };
function fakePage(initial: { url: string; text: string; elements: Element[] }) {
  const state = { ...initial, scrollY: 0, clicks: [] as string[] };
  let marked: Element | null = null;
  const page: PageSession = {
    async send() { return {}; },
    async waitForLoad() { return true; },
    async close() {},
    async evaluate<T>(expression: string): Promise<T> {
      if (expression === STATE_EXPRESSION) return { url: state.url, title: 'T', ready: 'complete', scrollY: state.scrollY, text: state.text } as T;
      if (expression.startsWith('window.scrollBy')) { state.scrollY += Number(/scrollBy\(0, (-?\d+)\)/.exec(expression)![1]); return undefined as T; }
      if (expression.includes('data-hafize-step=')) {
        if (!marked) return false as T;
        state.clicks.push(marked.text); marked.onClick?.(); marked = null; return true as T;
      }
      const want = JSON.parse(/const want = (".*?")\.toLocaleLowerCase/.exec(expression)![1]!).toLocaleLowerCase('tr');
      const hits = state.elements.filter((el) => el.text.toLocaleLowerCase('tr') === want);
      if (hits.length !== 1) return { found: hits.length } as T;
      marked = hits[0]!;
      return { found: 1, tag: marked.tag, inputType: marked.inputType ?? '', role: marked.role ?? (marked.tag === 'a' ? 'link' : 'button'), name: marked.text, href: marked.href ?? '', download: Boolean(marked.download) } as T;
    }
  };
  return { page, state };
}
const opts = { startUrl: new URL('https://kentrehberi.ankara.bel.tr/'), sleep: async () => {}, nonce: () => 'n1' };

describe('web page browse session', () => {
  it('validates the step plan', () => {
    expect(parseBrowseSteps([{ kind: 'click', text: '  Katmanlar ' }, { kind: 'scroll', dy: 400 }])).toEqual([{ kind: 'click', text: 'Katmanlar' }, { kind: 'scroll', dy: 400 }]);
    for (const bad of [[{ kind: 'type', text: 'x' }], [{ kind: 'click', text: '' }], [{ kind: 'scroll', dy: 99999 }], Array(7).fill({ kind: 'scroll', dy: 10 }), [{ kind: 'click', text: 'a', role: 'input' }]]) expect(() => parseBrowseSteps(bad)).toThrow('BROWSE_STEPS_INVALID');
  });

  it('runs safe clicks and scrolls and reports what really changed', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'Ana', elements: [] });
    state.elements.push({ text: 'Katmanlar', tag: 'button', inputType: 'button', onClick: () => { state.text = 'Katman listesi: 254'; } });
    state.elements.push({ text: 'Yardım', tag: 'button', inputType: 'button' });
    const result = await runBrowseSteps(page, [{ kind: 'click', text: 'Katmanlar' }, { kind: 'click', text: 'Yardım' }, { kind: 'scroll', dy: 300 }], opts);
    expect(result.steps.map((s) => [s.status, s.changed])).toEqual([['done', true], ['done', false], ['done', true]]);
    expect(result.content).toBe('Katman listesi: 254');
    expect(result.stoppedBecause).toBeUndefined();
  });

  it('never runs a consequential or submit step, and skips the rest', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'Form', elements: [
      { text: 'Başvuruyu gönder', tag: 'button', inputType: 'button' },
      { text: 'Ara', tag: 'button', inputType: 'submit' },
      { text: 'Katmanlar', tag: 'button', inputType: 'button' }
    ] });
    const first = await runBrowseSteps(page, [{ kind: 'click', text: 'Başvuruyu gönder' }, { kind: 'click', text: 'Katmanlar' }], opts);
    expect(first.steps.map((s) => s.status)).toEqual(['needs_approval', 'skipped']);
    expect(first.stoppedBecause).toBe('BROWSER_ACTION_NEEDS_APPROVAL');
    const second = await runBrowseSteps(page, [{ kind: 'click', text: 'Ara' }], opts);
    expect(second.steps[0]!.status).toBe('needs_approval');
    expect(state.clicks).toEqual([]);
  });

  it('refuses links to other hosts, downloads and CAPTCHA, and stops when a click leaves the host', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'x', elements: [
      { text: 'Dış site', tag: 'a', href: 'https://example.com/' },
      { text: 'PDF', tag: 'a', href: 'https://kentrehberi.ankara.bel.tr/a.pdf', download: true },
      { text: "I'm not a robot", tag: 'button', inputType: 'button' },
      { text: 'Kaçış', tag: 'button', inputType: 'button', onClick: () => { state.url = 'https://evil.example/'; state.text = 'secret'; } }
    ] });
    expect((await runBrowseSteps(page, [{ kind: 'click', text: 'Dış site' }], opts)).steps[0]!.code).toBe('BROWSER_HOST_NOT_ALLOWED');
    expect((await runBrowseSteps(page, [{ kind: 'click', text: 'PDF' }], opts)).steps[0]!.status).toBe('needs_approval');
    expect((await runBrowseSteps(page, [{ kind: 'click', text: "I'm not a robot" }], opts)).steps[0]!.code).toBe('BROWSER_CHALLENGE_NOT_BYPASSED');
    const escaped = await runBrowseSteps(page, [{ kind: 'click', text: 'Kaçış' }], opts);
    expect(escaped.stoppedBecause).toBe('BROWSER_TARGET_CHANGED');
    expect(escaped.content).toBe('');
    expect(state.clicks).toEqual(['Kaçış']);
  });

  it('reports missing and ambiguous targets instead of guessing', async () => {
    const { page } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'x', elements: [{ text: 'Aç', tag: 'button' }, { text: 'Aç', tag: 'a', href: 'https://kentrehberi.ankara.bel.tr/b' }] });
    expect((await runBrowseSteps(page, [{ kind: 'click', text: 'Yok' }], opts)).steps[0]!.status).toBe('not_found');
    expect((await runBrowseSteps(page, [{ kind: 'click', text: 'Aç' }], opts)).steps[0]!.status).toBe('ambiguous');
  });

  it('strips query strings from reported addresses', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/?token=abc', text: 'x', elements: [] });
    state.elements.push({ text: 'Git', tag: 'a', href: 'https://kentrehberi.ankara.bel.tr/harita?session=1', onClick: () => { state.url = 'https://kentrehberi.ankara.bel.tr/harita?session=1#x'; } });
    const result = await runBrowseSteps(page, [{ kind: 'click', text: 'Git' }], opts);
    expect(result.url).toBe('https://kentrehberi.ankara.bel.tr/harita');
    expect(result.steps[0]!.url).toBe('https://kentrehberi.ankara.bel.tr/harita');
  });
});
