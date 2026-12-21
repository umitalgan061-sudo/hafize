import { describe, expect, it } from 'vitest';
import { openHafizeDb } from './hafize-db.ts';
import { createOrchestrator } from './orchestrator.ts';
import { renderTaskCard, taskCard } from '../public/typed/task-card.ts';

const tools = [
  { name: 'web_search', description: 'arama', risk: 'low' as const },
  { name: 'web_page_read', description: 'sayfa', risk: 'low' as const },
  { name: 'shell_run', description: 'kabuk', risk: 'high' as const }
];
const models = { chatJson: async ({ purpose }: { purpose?: string }) => (purpose === 'orchestrator.critic' ? { decision: 'continue' } : { steps: [] }), chatText: async () => 'SONUÇ' };
const stateOf = (db: ReturnType<typeof openHafizeDb>, id: string) => String((db.prepare('SELECT state FROM orchestrator_runs WHERE id=?').get(id) as { state: string }).state);

describe('task card on a synthetic task (no production data)', () => {
  it('shows a live step only while the process runs it, and never after the process is gone', async () => {
    const db = openHafizeDb(':memory:');
    const first = createOrchestrator({ db, models });
    let liveCard: ReturnType<typeof taskCard> | null = null, checkpoint = '';
    const done = await first.run({ ownerId: 'u', traceId: 't', goal: 'iki kaynaklı araştırma', tools,
      initialPlan: [{ id: 'a', tool: 'web_search', title: 'Kaynak ara' }, { id: 'b', tool: 'reason', dependsOn: ['a'] }],
      executeTool: async () => {
        const row = first.list('u')[0]!;
        liveCard = taskCard(row, first.get(String(row.id), 'u'));
        checkpoint = stateOf(db, String(row.id));
        return { ok: true, value: 'kanıt' };
      } });
    expect(liveCard).toMatchObject({ live: true, state: 'Çalışıyor', activeStep: 'Kaynak ara', actions: ['pause', 'cancel', 'instruct'] });

    // The process stops in the middle of step a: the stored state still says "running".
    db.prepare('UPDATE orchestrator_runs SET state=?,status=? WHERE id=?').run(checkpoint, 'running', done.runId);
    const restarted = createOrchestrator({ db, models });
    const row = restarted.list('u')[0]!;
    const detail = restarted.get(done.runId, 'u');
    expect(detail.progress.current.map((s: { id: string }) => s.id)).toEqual(['a']);
    const card = taskCard(row, detail);
    expect(card.live).toBe(false);
    expect(card.state).not.toContain('Çalışıyor');
    expect(card.state).toBe('Duraklatıldı · sunucu kesildi');
    expect(card.activeStep).toBeNull();
    expect(card.actions).not.toContain('pause');
    expect(card.actions).not.toContain('cancel');
    expect(card.actions).not.toContain('resume');
    expect(card.notes.join(' ')).toContain('buradan sürdürülemiyor');
    // The list row alone gives the same answer.
    expect(taskCard(row)).toMatchObject({ live: false, activeStep: null });

    // A detached read-only run in the same position can be resumed, and the card offers exactly that.
    const parsed = JSON.parse(checkpoint); parsed.detachedReadOnly = true;
    db.prepare('UPDATE orchestrator_runs SET state=?,status=? WHERE id=?').run(JSON.stringify(parsed), 'running', done.runId);
    const again = createOrchestrator({ db, models });
    const resumable = taskCard(again.list('u')[0]!, again.get(done.runId, 'u'));
    expect(resumable.state).toBe('Duraklatıldı · sunucu kesildi, sürdürülebilir');
    expect(resumable.actions).toEqual(['resume', 'instruct']);
    db.close();
  });

  it('keeps a pending approval waiting after a restart and asks again instead of running it', async () => {
    const db = openHafizeDb(':memory:');
    const executed: string[] = [];
    const executeTool = async (name: string) => { executed.push(name); return { ok: true, value: 'tamam' }; };
    const paused = await createOrchestrator({ db, models }).run({ ownerId: 'u', traceId: 't', goal: 'komut', tools,
      initialPlan: [{ id: 'a', tool: 'web_search' }, { id: 'b', tool: 'shell_run', title: 'Komutu çalıştır', args: { command: 'dir' }, dependsOn: ['a'] }], executeTool });
    expect(paused.status).toBe('awaiting_approval');

    const restarted = createOrchestrator({ db, models });
    const card = taskCard(restarted.list('u')[0]!, restarted.get(paused.runId, 'u'));
    expect(card.state).toBe('Seni bekliyor · onayın gerekiyor');
    expect(card.pendingApproval).toEqual(['Komutu çalıştır']);
    expect(card.notes.join(' ')).toContain('yeniden onay istenir');
    expect(card.actions).toEqual(['instruct']);

    // Continuing without a fresh yes does not run the step.
    const asked: string[] = [];
    const declined = await restarted.resume({ ownerId: 'u', runId: paused.runId, tools, executeTool, requestApproval: async (step) => { asked.push(step.id); return false; } });
    expect(asked).toEqual(['b']);
    expect(executed).toEqual(['web_search']);
    expect(declined.steps.b!.status).toBe('skipped');
    db.close();
  });

  it('never repeats an external action whose result is unknown after a restart', async () => {
    const db = openHafizeDb(':memory:');
    const first = createOrchestrator({ db, models });
    let checkpoint = '', runId = '', calls = 0;
    await first.run({ ownerId: 'u', traceId: 't', goal: 'komut', tools, initialPlan: [{ id: 'b', tool: 'shell_run', title: 'Komutu çalıştır' }],
      requestApproval: async () => true,
      executeTool: async () => { calls++; const row = first.list('u')[0]!; runId = String(row.id); checkpoint = stateOf(db, runId); return { ok: true, value: 'tamam' }; } });
    db.prepare('UPDATE orchestrator_runs SET state=?,status=? WHERE id=?').run(checkpoint, 'running', runId);
    const restarted = createOrchestrator({ db, models });
    const result = await restarted.resume({ ownerId: 'u', runId, tools, executeTool: async () => { calls++; return { ok: true, value: 'tekrar' }; } });
    expect(calls).toBe(1);
    expect(result.abortReason).toBe('mutation_reconciliation_required');
    const card = taskCard(restarted.list('u')[0]!, restarted.get(runId, 'u'));
    expect(card.state).toBe('Seni bekliyor · bir dış işlemin sonucunu doğrulaman gerekiyor');
    expect(card.notes.join(' ')).toContain('kendiliğinden tekrarlamaz');
    expect(card.actions).not.toContain('resume');
    db.close();
  });
});

describe('task card during planning',()=>{
  const planningDetail={goal:'İki kaynaklı araştırma',status:'running',phase:'planning',plan:[],steps:{},progress:{total:0,done:[],current:[],next:[],awaitingApproval:[],failed:[],resumable:false,lifecycle:{state:'planning',reason:null}}};
  it('shows the actual planning stage and only allows cancellation while active',()=>{
    const card=taskCard({id:'planning-1',goal:planningDetail.goal,status:'running',phase:'planning',activeInProcess:true,progress:planningDetail.progress},planningDetail);
    expect(card.state).toBe('Planlanıyor');
    expect(card.activeStep).toBeNull();
    expect(card.actions).toEqual(['cancel']);
    expect(card.notes.join(' ')).toContain('henüz yürütülecek adımlar belirlenmedi');
  });
  it('does not present an interrupted planning request as resumable work',()=>{
    const detail={...planningDetail,progress:{...planningDetail.progress,lifecycle:{state:'paused',reason:'interrupted'},resumable:false}};
    const card=taskCard({id:'planning-2',goal:detail.goal,status:'running',phase:'planning',activeInProcess:false,interrupted:true,progress:detail.progress},detail);
    expect(card.state).toBe('Duraklatıldı · sunucu kesildi');
    expect(card.actions).toEqual([]);
    expect(card.notes.join(' ')).toContain('bu görev sürdürülemez');
  });
});

describe('task card fields from a finished run', () => {
  const detail = {
    goal: 'Eskişehir otelleri', status: 'succeeded',
    plan: [
      { id: 'a', tool: 'web_page_read', title: 'Birinci sayfa', args: { url: 'https://u:p@otel-a.example.com/oda?checkin=2026-12-27&sessionId=99#x' } },
      { id: 'b', tool: 'web_search', title: 'Arama', args: { query: 'otel' } },
      { id: 'c', tool: 'reason', title: 'Rapor yaz' },
      { id: 'd', tool: 'web_page_read', title: 'Okunamayan', args: { url: 'https://gizli.example.com/' } }
    ],
    steps: {
      a: { status: 'succeeded', attempts: 1, output: 'metin', endedAt: Date.UTC(2026, 11, 18, 10, 0) },
      b: { status: 'succeeded', attempts: 1, output: 'sonuç https://otel-b.example.com/liste?token=abc ve javascript:alert(1)', endedAt: Date.UTC(2026, 11, 18, 10, 1) },
      c: { status: 'succeeded', attempts: 1, output: 'kısa rapor', endedAt: Date.UTC(2026, 11, 18, 10, 2) },
      d: { status: 'failed', attempts: 2, error: 'HTTP_403' }
    },
    finalAnswer: 'Rapor hazır: [otel-raporu.docx (5120 bayt, geçici sunucu dosyası)](/api/files/file_0123456789abcdef0123) ve başka bir yer https://evil.example.com/indir',
    progress: { total: 4, done: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], current: [], awaitingApproval: [], failed: [{ id: 'd', title: 'Okunamayan', error: 'HTTP_403' }], resumable: false, lifecycle: { state: 'completed', reason: null } }
  };
  const row = { id: 'r1', goal: 'Eskişehir otelleri', status: 'succeeded', activeInProcess: false, interrupted: false, progress: { done: 3, total: 4, resumable: false, lifecycle: { state: 'completed', reason: null } } };

  it('lists only sources a successful step read, without secrets, and only the server file link', () => {
    const card = taskCard(row, detail);
    expect(card.state).toBe('Tamamlandı');
    expect(card.sources).toEqual(['https://otel-a.example.com/oda?checkin=2026-12-27', 'https://otel-b.example.com/liste']);
    expect(card.sources.join(' ')).not.toMatch(/gizli|token|session|u:p/);
    expect(card.file).toEqual({ name: 'otel-raporu.docx', url: '/api/files/file_0123456789abcdef0123' });
    expect(card.lastVerified?.title).toBe('Rapor yaz');
    expect(card.failed).toEqual(['Okunamayan: HTTP_403']);
    expect(card.progress).toBe('3/4 adım tamamlandı');
    expect(card.actions).toEqual([]);
  });

  it('shows no file when the run produced none, and never invents one from another address', () => {
    const card = taskCard(row, { ...detail, finalAnswer: 'Dosya: https://evil.example.com/files/x.docx' });
    expect(card.file).toBeNull();
  });

  it('draws only the allowed actions, with safe links', async () => {
    const card = taskCard(row, detail);
    const live = { ...card, actions: ['pause', 'cancel'] as const };
    const pressed: string[] = [];
    const root = renderTaskCard({ ...live, actions: [...live.actions] }, (action) => { pressed.push(action); }, fakeDocument()) as unknown as FakeNode;
    const buttons = root.all('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Duraklat', 'İptal et']);
    await buttons[1]!.click();
    expect(pressed).toEqual(['cancel']);
    const links = root.all('a');
    expect(links.filter((a) => a.attrs.download !== undefined).map((a) => a.href)).toEqual(['/api/files/file_0123456789abcdef0123']);
    expect(links.filter((a) => a.target === '_blank').every((a) => a.rel === 'noopener noreferrer')).toBe(true);
  });
});

// A minimal document: enough for renderTaskCard, so the drawing is checked without a browser.
class FakeNode {
  children: FakeNode[] = []; className = ''; textContent = ''; attrs: Record<string, string> = {}; dataset: Record<string, string> = {};
  href = ''; target = ''; rel = ''; type = ''; disabled = false; private handlers: Array<() => unknown> = [];
  constructor(readonly tagName: string) {}
  append(...nodes: FakeNode[]) { this.children.push(...nodes); }
  prepend(...nodes: FakeNode[]) { this.children.unshift(...nodes); }
  setAttribute(name: string, value: string) { this.attrs[name] = value; }
  addEventListener(_: string, handler: () => unknown) { this.handlers.push(handler); }
  async click() { for (const handler of this.handlers) await handler(); }
  all(tag: string): FakeNode[] { return this.children.flatMap((child) => [...(child.tagName === tag ? [child] : []), ...child.all(tag)]); }
}
function fakeDocument(): Document {
  return { createElement: (tag: string) => new FakeNode(tag), createTextNode: (value: string) => Object.assign(new FakeNode('#text'), { textContent: value }) } as unknown as Document;
}
