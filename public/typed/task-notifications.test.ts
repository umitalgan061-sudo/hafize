import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installTaskNotifications, MUTED_KEY, noticeChat, noticeLink, noticeId, type TaskResult } from './task-notifications.ts';

const SEEN_KEY = 'hafize.taskResults.seen.v1';
const result = (index: number): TaskResult => ({ id: `result_${index}`, task: `görev ${index}`, ok: true, content: 'x', error: '', createdAt: '2026-11-09T05:30:00.000Z', readAt: null });

/** A page with the given unread results on the server and notification permission already given. */
function page(results: TaskResult[], stored: Record<string, string> = { [SEEN_KEY]: '[]' }, visible = false, behavior={ready:true,readOk:true}) {
  const store = new Map(Object.entries(stored));
  const shown: Array<{ title: string; tag?: string }> = [];
  const chats: Array<Record<string, unknown>> = [];
  const marked: string[][] = [];
  class FakeNotification {
    static permission = 'granted';
    onclick: (() => void) | null = null;
    constructor(title: string, options: { tag?: string } = {}) { shown.push({ title, tag: options.tag }); }
    close() { /* nothing to close */ }
  }
  const root = {
    Notification: FakeNotification,
    localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } },
    fetch: async (path: string, init?: RequestInit) => { if (String(path).endsWith('/read')) { marked.push(JSON.parse(String(init?.body)).ids); return new Response('{}',{status:behavior.readOk?200:503}); } return new Response(JSON.stringify({ results })); },
    // The chat screen's side: it takes the notice and says it has the conversation.
    dispatchEvent: (event: CustomEvent) => { chats.push(event.detail); event.detail.found = behavior.ready; if (event.detail.open&&behavior.ready) event.detail.opened = true; return true; },
    document: { visibilityState: visible ? 'visible' : 'hidden' },
    setTimeout: () => 0,
    focus: () => undefined
  } as unknown as typeof globalThis;
  const documentRef = { querySelector: () => null, querySelectorAll: () => [], documentElement: {}, createElement: () => ({}) } as unknown as Document;
  const stop = installTaskNotifications(documentRef, root);
  return { shown, store, stop, chats, marked };
}

describe('task result notices', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('a full list of unread results is announced once, as one notice, and never again', async () => {
    const p = page(Array.from({ length: 1000 }, (_, index) => result(index)));
    await vi.advanceTimersByTimeAsync(0);
    expect(p.shown.length).toBe(1);
    expect(p.shown[0].title).toBe('Hafize: 1000 görev sonucu');
    // The next minutes: with only 200 ids remembered, 800 of these came back as new every single minute.
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(p.shown.length).toBe(1);
    expect(JSON.parse(p.store.get(SEEN_KEY) ?? '[]').length).toBe(1000);
    p.stop?.();
  });

  it('one new result is announced by itself', async () => {
    const p = page([result(1)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(p.shown).toEqual([{ title: 'Hafize görevi tamamlandı', tag: 'hafize-gorev-sonucu' }]);
    p.stop?.();
  });

  it('nothing is shown once the owner has turned notices off, and it is not saved up for later', async () => {
    const p = page([result(1), result(2)], { [SEEN_KEY]: '[]', [MUTED_KEY]: '1' });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(p.shown.length).toBe(0);
    p.store.delete(MUTED_KEY);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(p.shown.length).toBe(0);
    p.stop?.();
  });
});

describe('a hidden tab', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it('asks less and less often, then stops until the tab is shown again', async () => {
    let calls = 0;
    const listeners = new Map<string, () => void>();
    const documentRef = { visibilityState: 'hidden', querySelector: () => null, querySelectorAll: () => [], documentElement: {}, createElement: () => ({}),
      addEventListener: (type: string, fn: () => void) => { listeners.set(type, fn); }, removeEventListener: () => undefined } as unknown as Document & { visibilityState: string };
    const root = { localStorage: { getItem: () => '[]', setItem: () => undefined }, fetch: async () => { calls++; return new Response(JSON.stringify({ results: [] })); },
      dispatchEvent: () => true, setTimeout: () => 0, addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as typeof globalThis;
    const stop = installTaskNotifications(documentRef, root);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const inGrace = calls;
    expect(inGrace).toBeGreaterThan(1);
    expect(inGrace).toBeLessThanOrEqual(6);
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(calls).toBe(inGrace);
    (documentRef as { visibilityState: string }).visibilityState = 'visible';
    listeners.get('visibilitychange')?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(inGrace + 1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(inGrace + 2);
    stop?.();
  });
});

describe('the result list in Settings', () => {
  it('builds rows for the newest results only, however long the log is', async () => {
    vi.useFakeTimers();
    const rows: unknown[] = [];
    const node = () => {
      const self: Record<string, unknown> & { children: unknown[] } = { children: [], className: '', textContent: '', type: '',
        append: (...items: unknown[]) => { self.children.push(...items); }, replaceChildren: (...items: unknown[]) => { self.children = items; },
        setAttribute: () => undefined, addEventListener: () => undefined, querySelector: () => null, insertBefore: (item: unknown) => { self.children.push(item); }, remove: () => undefined, scrollIntoView: () => undefined };
      return self;
    };
    const host = node();
    const made: Array<ReturnType<typeof node>> = [];
    const documentRef = { querySelector: (selector: string) => (selector === '.settings-workspace' ? host : null), querySelectorAll: () => [], documentElement: {},
      createElement: () => { const item = node(); made.push(item); return item; } } as unknown as Document;
    const store = new Map([[SEEN_KEY, '[]']]);
    const root = { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } },
      fetch: async () => new Response(JSON.stringify({ results: Array.from({ length: 1000 }, (_, index) => result(index)) })), setTimeout: () => 0 } as unknown as typeof globalThis;
    const stop = installTaskNotifications(documentRef, root);
    await vi.advanceTimersByTimeAsync(0);
    rows.push(...made.filter((item) => item.className === 'task-result' || item.className === 'task-result is-failed'));
    expect(rows.length).toBe(20);
    expect(made.some((item) => item.textContent === 'Kalan 980 sonucu göster')).toBe(true);
    expect(made.some((item) => item.textContent === 'Tümünü temizle')).toBe(true);
    stop?.();
    vi.useRealTimers();
  });
});

describe('a finished task as a conversation', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('new results become one chat, are marked read, and raise no notice while Hafize is on the screen', async () => {
    const p = page([result(1), result(2)], { [SEEN_KEY]: '[]' }, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(p.chats.length).toBe(1);
    expect(p.chats[0].open).toBe(false);
    expect(String(p.chats[0].id)).toMatch(/^bildirim-result_/);
    expect(p.marked).toEqual([['result_2', 'result_1']]);
    expect(p.shown.length).toBe(0);
    p.stop?.();
  });

  it('with notices turned off the chat is still made, quietly', async () => {
    const p = page([result(1)], { [SEEN_KEY]: '[]', [MUTED_KEY]: '1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(p.chats.length).toBe(1);
    expect(p.shown.length).toBe(0);
    p.stop?.();
  });

  it('says what the task was, when it ran and what came of it', () => {
    const chat = noticeChat([{ ...result(7), task: 'Her sabah hava durumunu özetle', content: 'Ankara 12°, parçalı bulutlu.' }]);
    expect(chat?.id).toBe('bildirim-result_7');
    expect(chat?.title).toBe('Her sabah hava durumunu özetle');
    expect(chat?.content).toContain('**Görev:** Her sabah hava durumunu özetle');
    expect(chat?.content).toContain('Ankara 12°, parçalı bulutlu.');
    expect(chat?.content).toContain('**Sonuç:** tamamlandı');
  });

  it('tells a failed task as failed, and several results in one chat', () => {
    const failed = noticeChat([{ ...result(1), ok: false, error: 'SCHEDULE_AGENT_RUN_FAILED', content: '' }]);
    expect(failed?.content).toContain('Bu görev tamamlanamadı: Görev çalıştırılamadı.');
    const many = noticeChat(Array.from({ length: 12 }, (_, index) => result(index)));
    expect(many?.title).toBe('12 görev sonucu');
    expect(many?.ids.length).toBe(12);
    expect((many?.content.match(/^### /gm) ?? []).length).toBe(8);
    expect(noticeChat([])).toBe(null);
  });
});

describe('durable notification handoff',()=>{
 beforeEach(()=>vi.useFakeTimers());afterEach(()=>vi.useRealTimers());
 it('does not lose an unread result when the chat has not accepted it yet',async()=>{
  const behavior={ready:false,readOk:true};const p=page([result(1)],{[SEEN_KEY]:'[]'},false,behavior);
  await vi.advanceTimersByTimeAsync(0);expect(p.marked).toHaveLength(0);expect(p.shown).toHaveLength(0);expect(JSON.parse(p.store.get(SEEN_KEY)!)).toEqual([]);
  behavior.ready=true;await vi.advanceTimersByTimeAsync(60000);expect(p.marked).toHaveLength(1);expect(p.shown).toHaveLength(1);p.stop?.();
 });
 it('retries a failed read acknowledgement without showing the notification twice',async()=>{
  const behavior={ready:true,readOk:false};const p=page([result(1)],{[SEEN_KEY]:'[]'},false,behavior);
  await vi.advanceTimersByTimeAsync(0);expect(p.shown).toHaveLength(1);behavior.readOk=true;await vi.advanceTimersByTimeAsync(60000);expect(p.marked.length).toBeGreaterThan(1);expect(p.shown).toHaveLength(1);p.stop?.();
 });
 it('routes specific notifications without allowing arbitrary external destinations',()=>{
  expect(noticeId(noticeLink('bildirim-res_watch_123'))).toBe('bildirim-res_watch_123');expect(noticeId('https://evil.example/?bildirim=bildirim-res_watch_123')).toBe('');expect(noticeId('/admin.html?bildirim=bildirim-res_watch_123')).toBe('');expect(noticeLink('bad/id')).toBe('/?bildirim=1');
 });
});
