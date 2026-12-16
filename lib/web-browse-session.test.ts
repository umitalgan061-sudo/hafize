import { describe, expect, it } from 'vitest';
import { parseBrowseSteps, runBrowseSteps, STATE_EXPRESSION } from './web-browse-session.ts';
import type { PageSession } from './headless-browser.ts';

type Element = { text: string; tag: string; inputType?: string; role?: string; href?: string; download?: boolean; onClick?: () => void };
type Field = { label: string; inputType?: string; autocomplete?: string; name?: string; value?: string; onInput?:()=>void };
type Select = { label: string; name?: string; options: string[]; chosen?: string; onChange?: () => void };
function fakePage(initial: { url: string; text: string; elements: Element[]; fields?: Field[]; selects?: Select[] }) {
  const state = { ...initial, fields: initial.fields ?? [], selects: initial.selects ?? [], scrollY: 0, clicks: [] as string[], onScroll: undefined as undefined|(()=>void) };
  let marked: Element | null = null;
  let markedField: Field | null = null;
  let markedSelect: Select | null = null;
  const page: PageSession = {
    async send() { return {}; },
    async waitForLoad() { return true; },
    async close() {},
    async evaluate<T>(expression: string): Promise<T> {
      expect(() => new Function(`return ${expression}`)).not.toThrow();
      if (expression === STATE_EXPRESSION) return { url: state.url, title: 'T', ready: 'complete', scrollY: state.scrollY, text: state.text } as T;
      if (expression.startsWith('window.scrollBy')) { state.scrollY += Number(/scrollBy\(0, (-?\d+)\)/.exec(expression)![1]); state.onScroll?.();return undefined as T; }
      if (expression.includes('HTMLSelectElement')) { if (!markedSelect) return 'not_found' as T; const want = JSON.parse(/const want = (".*?")\.toLocaleLowerCase/.exec(expression)![1]!).toLocaleLowerCase('tr'); const hits = markedSelect.options.filter((o) => o.toLocaleLowerCase('tr') === want); const target = markedSelect; markedSelect = null; if (hits.length !== 1) return (hits.length ? 'ambiguous' : 'not_found') as T; target.chosen = hits[0]; target.onChange?.(); return 'chosen' as T; }
      if (expression.includes('HTMLTextAreaElement')) { if (!markedField) return false as T; markedField.value = JSON.parse(/\.call\(el, (".*?")\);/.exec(expression)![1]!); markedField.onInput?.();markedField = null; return true as T; }
      if (expression.includes('el.click()')) { if (!marked) return false as T; state.clicks.push(marked.text); marked.onClick?.(); marked = null; return true as T; }
      if (expression.includes('removeAttribute')) { marked = null; markedField = null; markedSelect = null; return true as T; }
      const want = JSON.parse(/const want = (".*?")\.toLocaleLowerCase/.exec(expression)![1]!).toLocaleLowerCase('tr');
      if (expression.includes("hafizeAll('select')")) {
        const hits = state.selects.filter((select) => select.label.toLocaleLowerCase('tr') === want);
        if (hits.length !== 1) return { found: hits.length } as T;
        markedSelect = hits[0]!;
        return { found: 1, tag: 'select', inputType: 'select-one', autocomplete: '', fieldName: markedSelect.name ?? '', name: markedSelect.label } as T;
      }
      if (expression.includes('CSS.escape')) {
        const hits = state.fields.filter((field) => field.label.toLocaleLowerCase('tr') === want);
        if (hits.length !== 1) return { found: hits.length } as T;
        markedField = hits[0]!;
        return { found: 1, tag: 'input', inputType: markedField.inputType ?? 'text', autocomplete: markedField.autocomplete ?? '', fieldName: markedField.name ?? '', name: markedField.label } as T;
      }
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
    for (const bad of [[{ kind: 'type', field: 'Ara' }], [{ kind: 'type', field: 'Ara', value: 'x'.repeat(501) }], [{ kind: 'press', key: 'Enter' }], [{ kind: 'click', text: '' }], [{ kind: 'scroll', dy: 99999 }], Array(7).fill({ kind: 'scroll', dy: 10 }), [{ kind: 'click', text: 'a', role: 'input' }]]) expect(() => parseBrowseSteps(bad)).toThrow('BROWSE_STEPS_INVALID');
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

  it('types into an ordinary field but never into password, card or code fields', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'x', elements: [], fields: [
      { label: 'Ara' }, { label: 'Parola', inputType: 'password' }, { label: 'Kart numarası' }, { label: 'Kod', autocomplete: 'one-time-code' }
    ] });
    const ok = await runBrowseSteps(page, [{ kind: 'type', field: 'Ara', value: 'imar planı' }], opts);
    expect(ok.steps[0]).toMatchObject({ status: 'done', changed: true });
    expect(state.fields[0]!.value).toBe('imar planı');
    for (const field of ['Parola', 'Kart numarası', 'Kod']) {
      const refused = await runBrowseSteps(page, [{ kind: 'type', field, value: '1234' }], opts);
      expect(refused.steps[0]!.code).toBe('BROWSER_SENSITIVE_FIELD');
    }
    expect(state.fields.slice(1).every((field) => field.value === undefined)).toBe(true);
  });

  it('chooses a drop-down option by its text, refuses card and identity drop-downs, and never guesses', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'liste', elements: [], selects: [
      { label: 'İlçe', options: ['Seçiniz', 'Çankaya', 'Keçiören'], onChange: () => { state.text = 'Çankaya sonuçları'; } },
      { label: 'Son kullanma ay', options: ['01', '02'] },
      { label: 'Sıralama', options: ['En yeni', 'En yeni'] }
    ] });
    const ok = await runBrowseSteps(page, [{ kind: 'select', field: 'İlçe', option: 'çankaya' }], opts);
    expect(ok.steps[0]).toMatchObject({ kind: 'select', status: 'done', changed: true });
    expect(state.selects[0]!.chosen).toBe('Çankaya');
    expect(ok.content).toBe('Çankaya sonuçları');
    const card = await runBrowseSteps(page, [{ kind: 'select', field: 'Son kullanma ay', option: '01' }], opts);
    expect(card.steps[0]!.code).toBe('BROWSER_SENSITIVE_FIELD');
    expect(state.selects[1]!.chosen).toBeUndefined();
    const missing = await runBrowseSteps(page, [{ kind: 'select', field: 'İlçe', option: 'Mamak' }, { kind: 'scroll', dy: 100 }], opts);
    expect(missing.steps.map((s) => [s.status, s.code])).toEqual([['not_found', 'BROWSE_OPTION_NOT_FOUND'], ['skipped', 'BROWSE_OPTION_NOT_FOUND']]);
    const twice = await runBrowseSteps(page, [{ kind: 'select', field: 'Sıralama', option: 'En yeni' }], opts);
    expect(twice.steps[0]!.status).toBe('ambiguous');
    expect(parseBrowseSteps([{ kind: 'select', field: ' İlçe ', option: ' Çankaya ' }])).toEqual([{ kind: 'select', field: 'İlçe', option: 'Çankaya' }]);
    for (const bad of [[{ kind: 'select', field: 'İlçe' }], [{ kind: 'select', option: 'Çankaya' }], [{ kind: 'select', field: 'İlçe', option: 'x'.repeat(201) }]]) expect(() => parseBrowseSteps(bad)).toThrow('BROWSE_STEPS_INVALID');
  });

  it('runs one consequential click only after the user says yes, showing what was typed', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'Arama', elements: [
      { text: 'Ara', tag: 'button', inputType: 'submit', onClick: () => { state.text = '3 sonuç'; } },
      { text: 'Yeniden ara', tag: 'button', inputType: 'submit' }
    ], fields: [{ label: 'Adres' }] });
    const asked: unknown[] = [];
    const declined = await runBrowseSteps(page, [{ kind: 'type', field: 'Adres', value: 'Kızılay' }, { kind: 'click', text: 'Ara' }], { ...opts, approve: async (request) => { asked.push(request); return false; } });
    expect(declined.steps.map((s) => s.status)).toEqual(['done', 'declined']);
    expect(state.clicks).toEqual([]);
    expect(asked).toEqual([{ host: 'kentrehberi.ankara.bel.tr', label: 'Ara', typed: [{ field: 'Adres', value: 'Kızılay' }] }]);
    const approved = await runBrowseSteps(page, [{ kind: 'click', text: 'Ara' }, { kind: 'click', text: 'Yeniden ara' }], { ...opts, approve: async () => true });
    // Only one consequential step per session; the second is not even asked about.
    expect(approved.steps.map((s) => [s.status, s.code])).toEqual([['done', 'APPROVED'], ['needs_approval', 'BROWSER_ACTION_NEEDS_APPROVAL']]);
    expect(approved.content).toBe('3 sonuç');
    expect(state.clicks).toEqual(['Ara']);
  });

  it('never asks to run a download, even with an approver', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'x', elements: [{ text: 'PDF', tag: 'a', href: 'https://kentrehberi.ankara.bel.tr/a.pdf', download: true }] });
    let asked = false;
    const result = await runBrowseSteps(page, [{ kind: 'click', text: 'PDF' }], { ...opts, approve: async () => { asked = true; return true; } });
    expect(result.steps[0]!.status).toBe('needs_approval');
    expect(asked).toBe(false);
    expect(state.clicks).toEqual([]);
  });
  it('does not read or act on a page that initially escaped its permitted host',async()=>{
    const {page,state}=fakePage({url:'https://other.example/',text:'outside',elements:[{text:'Git',tag:'button'}]});
    const result=await runBrowseSteps(page,[{kind:'click',text:'Git'}],opts);
    expect(result).toMatchObject({url:'',content:'',stoppedBecause:'BROWSER_TARGET_CHANGED'});
    expect(state.clicks).toEqual([]);
  });
  it('stops and discards content after scroll or typing causes navigation',async()=>{
    const {page,state}=fakePage({url:opts.startUrl.href,text:'inside',elements:[],fields:[{label:'Ara'}]});
    const escape=()=>{state.url='https://other.example/';state.text='outside';};
    state.onScroll=escape;
    const scroll=await runBrowseSteps(page,[{kind:'scroll',dy:200}],opts);
    expect(scroll).toMatchObject({content:'',stoppedBecause:'BROWSER_TARGET_CHANGED'});
    expect(scroll.steps[0]?.status).toBe('failed');
    state.url=opts.startUrl.href;state.text='inside';state.fields[0]!.onInput=escape;
    const typed=await runBrowseSteps(page,[{kind:'type',field:'Ara',value:'test'}],opts);
    expect(typed).toMatchObject({content:'',stoppedBecause:'BROWSER_TARGET_CHANGED'});
    expect(typed.steps[0]?.status).toBe('failed');
  });
  it('denies changed approval target or host and does not run the click',async()=>{
    const {page,state}=fakePage({url:opts.startUrl.href,text:'inside',elements:[{text:'Gönder',tag:'button',inputType:'submit'}]});
    const result=await runBrowseSteps(page,[{kind:'click',text:'Gönder'}],{...opts,approve:async()=>{state.elements[0]!.inputType='button';return true;}});
    expect(result.steps[0]).toMatchObject({status:'denied',code:'BROWSER_APPROVAL_TARGET_CHANGED'});
    expect(state.clicks).toEqual([]);
    state.elements[0]!.inputType='submit';
    const redirected=await runBrowseSteps(page,[{kind:'click',text:'Gönder'}],{...opts,approve:async()=>{state.url='https://other.example/';state.text='outside';return true;}});
    expect(redirected).toMatchObject({content:'',stoppedBecause:'BROWSER_TARGET_CHANGED'});
    expect(state.clicks).toEqual([]);
  });
  it('does not ask approval for an external consequential or javascript link',async()=>{
    const {page,state}=fakePage({url:opts.startUrl.href,text:'inside',elements:[{text:'Satın al',tag:'a',href:'https://other.example/'},{text:'Git',tag:'a',href:'javascript:void(0)'}]});
    let asked=0;
    for(const text of ['Satın al','Git']){
      const result=await runBrowseSteps(page,[{kind:'click',text}],{...opts,approve:async()=>{asked++;return true;}});
      expect(result.steps[0]).toMatchObject({status:'denied',code:'BROWSER_HOST_NOT_ALLOWED'});
    }
    expect(asked).toBe(0);expect(state.clicks).toEqual([]);
  });

});

describe('result verification and new-tab links', () => {
  it('reports whether the final page shows the expected text', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'Ana sayfa', elements: [{ text: 'Ara', tag: 'button', inputType: 'button', onClick: () => { state.text = 'Arama   sonuçları: 3 kayıt'; } }] });
    const found = await runBrowseSteps(page, [{ kind: 'click', text: 'Ara' }], { ...opts, expect: 'arama sonuçları' });
    expect(found.verification).toEqual({ expected: 'arama sonuçları', found: true });
    const missing = await runBrowseSteps(page, [], { ...opts, expect: 'Teşekkürler' });
    expect(missing.verification).toEqual({ expected: 'Teşekkürler', found: false });
    expect((await runBrowseSteps(page, [], opts)).verification).toBeUndefined();
  });
  it('never verifies against a page outside the allowed host', async () => {
    const { page, state } = fakePage({ url: 'https://kentrehberi.ankara.bel.tr/', text: 'Ana sayfa', elements: [{ text: 'Git', tag: 'button', inputType: 'button', onClick: () => { state.url = 'https://evil.example/'; state.text = 'Başarılı'; } }] });
    const result = await runBrowseSteps(page, [{ kind: 'click', text: 'Git' }], { ...opts, expect: 'Başarılı' });
    expect(result.verification).toEqual({ expected: 'Başarılı', found: false });
    expect(result.content).toBe('');
  });
  it('validates the expectation and keeps new-tab links in the session tab', async () => {
    const { parseBrowseExpectation, clickExpression } = await import('./web-browse-session.ts');
    expect(parseBrowseExpectation(undefined)).toBeNull();
    expect(parseBrowseExpectation('  Sonuç  bulundu ')).toBe('Sonuç bulundu');
    expect(() => parseBrowseExpectation('x'.repeat(201))).toThrow('BROWSE_EXPECT_INVALID');
    expect(() => parseBrowseExpectation(42)).toThrow('BROWSE_EXPECT_INVALID');
    const expression = clickExpression('n1');
    expect(() => new Function(`return ${expression}`)).not.toThrow();
    expect(expression).toContain("setAttribute('target', '_self')");
  });
});

it('waits for a late result without repeating the action',async()=>{
 let clicks=0,polls=0;
 const {page,state}=fakePage({url:'https://kentrehberi.ankara.bel.tr/',text:'Ara',elements:[{text:'Ara',tag:'button',inputType:'button',onClick:()=>{clicks++;}}]});
 const report=await runBrowseSteps(page,[{kind:'click',text:'Ara'}],{...opts,expect:'3 sonuç',sleep:async ms=>{if(ms===300&&++polls===2)state.text='3 sonuç';}});
 expect(report.verification?.found).toBe(true);
 expect(clicks).toBe(1);
 expect(polls).toBe(2);
});
it('never verifies a missing click from text already on the page',async()=>{
 const {page}=fakePage({url:'https://kentrehberi.ankara.bel.tr/',text:'Tamamlandı',elements:[]});
 const report=await runBrowseSteps(page,[{kind:'click',text:'Devam'}],{...opts,expect:'Tamamlandı'});
 expect(report.verification?.found).toBe(false);
});
