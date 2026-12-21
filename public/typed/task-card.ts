/** One card per multi-step task: what it is doing now, why, what waits on the owner, the last result
 * that a step actually returned, its sources and its file, and only the actions that can work now.
 * Built from what the server reports (list row and, when opened, the run detail); nothing is guessed:
 * a run whose process is gone never shows as running or with an active step. */
import { taskStatusLabel } from './task-status.ts';
import { displayUrl } from './safe-url.ts';

type Json = Record<string, any>;
export type TaskCardAction = 'pause' | 'cancel' | 'resume' | 'instruct';
export interface TaskCard {
  goal: string;
  /** The lifecycle label with its reason, e.g. "Duraklatıldı · sunucu kesildi, sürdürülebilir". */
  state: string;
  /** True only while this server process runs the task. */
  live: boolean;
  /** Step running right now; null when nothing runs. */
  activeStep: string | null;
  pendingApproval: string[];
  /** The latest step that finished with a result, and when. */
  lastVerified: { title: string; at: string } | null;
  progress: string;
  sources: string[];
  file: { name: string; url: string } | null;
  failed: string[];
  notes: string[];
  actions: TaskCardAction[];
}

const at = (value: unknown) => {
  const time = typeof value === 'number' ? value : Date.parse(String(value || ''));
  return Number.isFinite(time) ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(time)) : '';
};
// Only a file this server stored for the owner, at its own download path; never another address.
const FILE_LINK = /\[([^\]\n]{1,120})\]\((\/api\/files\/file_[0-9a-f]{20})\)|(\/api\/files\/file_[0-9a-f]{20})/;
const URL_IN_TEXT = /https?:\/\/[^\s"'<>)\]]+/g;
const SOURCE_TOOLS = new Set(['web_page_read', 'web_page_render', 'web_search', 'news_search', 'wikipedia_lookup']);
const text = (value: unknown) => (typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value));

function sourcesOf(detail: Json): string[] {
  const seen = new Set<string>();
  for (const step of detail.plan || []) {
    const info = detail.steps?.[step.id];
    if (info?.status !== 'succeeded' || !SOURCE_TOOLS.has(String(step.tool))) continue;
    const found = [typeof step.args?.url === 'string' ? step.args.url : '', ...(text(info.output).match(URL_IN_TEXT) || [])];
    for (const raw of found) { const url = displayUrl(raw); if (url.startsWith('https://') || url.startsWith('http://')) seen.add(url); }
  }
  return [...seen].slice(0, 6);
}

function fileOf(detail: Json): { name: string; url: string } | null {
  for (const value of [detail.finalAnswer, ...Object.values(detail.steps || {}).map((info: any) => info?.status === 'succeeded' ? info.output : undefined)]) {
    const match = text(value).match(FILE_LINK);
    if (match) return { name: (match[1] || 'Dosya').replace(/\s*\([^)]*bayt[^)]*\)\s*$/, ''), url: match[2] || match[3]! };
  }
  return null;
}

function lastVerifiedOf(detail: Json): TaskCard['lastVerified'] {
  let best: { title: string; ended: number } | null = null;
  for (const step of detail.plan || []) {
    const info = detail.steps?.[step.id];
    if (info?.status !== 'succeeded' || info.output === undefined) continue;
    const ended = Number(info.endedAt) || 0;
    if (!best || ended >= best.ended) best = { title: String(step.title || step.id), ended };
  }
  return best ? { title: best.title, at: best.ended ? at(best.ended) : '' } : null;
}

/** row: an entry of GET /api/orchestrator/runs. detail: GET /api/orchestrator/runs/:id, when opened. */
export function taskCard(row: Json, detail?: Json | null): TaskCard {
  const live = row.activeInProcess === true;
  const summary = row.progress || {};
  const view = detail?.progress || {};
  const life = (detail?.progress?.lifecycle || summary.lifecycle) as { state?: string; reason?: string } | undefined;
  const state = taskStatusLabel({ status: detail?.status ?? row.status, interrupted: row.interrupted, restoredHistoryOnly: row.restoredHistoryOnly ?? detail?.restoredHistoryOnly, progress: { ...summary, ...(detail ? view : {}), lifecycle: life ?? null } });
  // A step stored as running is only running while the process is alive.
  const activeStep = live ? (view.current || []).map((step: Json) => String(step.title || step.id))[0] ?? null : null;
  const pendingApproval = (view.awaitingApproval || []).map((step: Json) => String(step.title || step.id));
  const done = Array.isArray(view.done) ? view.done.length : Number(summary.done) || 0;
  const total = Number(view.total ?? summary.total) || 0;
  const notes: string[] = [];
  const planning = life?.state === 'planning' || row.phase === 'planning' || detail?.phase === 'planning';
  if (planning) {
    if (life?.state === 'cancelled') notes.push('Planlama iptal edildi; bu görev çalışmıyor.');
    else if (life?.state === 'failed') notes.push('Görev planı oluşturulamadı; çalıştırılacak adım kaydedilmedi.');
    else notes.push(live ? 'Görev planı hazırlanıyor; henüz yürütülecek adımlar belirlenmedi. Bu aşamada yalnızca iptal edilebilir.' : 'Plan hazırlanırken sunucu süreci kesilmiş. Henüz adım planı kaydedilmediği için bu görev sürdürülemez; yeni görev başlatılmalı.');
  }
  if (life?.state === 'waiting_for_user' && life.reason === 'approval') notes.push('Onay bekleyen adım kendiliğinden çalışmaz. Görev yeniden çalıştırıldığında adımın riski o anki kurallarla tekrar değerlendirilir ve yeniden onay istenir.');
  if (life?.state === 'waiting_for_user' && life.reason === 'reconcile') notes.push('Sonucu bilinmeyen bir dış işlem var; Hafize onu kendiliğinden tekrarlamaz. Önce işlemin gerçekten yapılıp yapılmadığını kontrol et.');
  if (life?.state === 'paused' && life.reason === 'interrupted' && !live) notes.push(summary.resumable || view.resumable ? 'Sunucu süreci durduğu için görev şu an çalışmıyor. Sürdür ile tamamlanan adımlar tekrarlanmadan devam eder.' : 'Sunucu süreci durduğu için görev şu an çalışmıyor ve bu görev buradan sürdürülemiyor.');
  if ((view.resumeBlockedBy ?? null) === 'BUDGET_EXHAUSTED') notes.push('Bu görev ayrılan bütçeyi bitirdi; devam etmek için yeni bir görev başlatın.');
  if (row.restoredHistoryOnly || detail?.restoredHistoryOnly) notes.push('Bu kayıt yedekten geri yüklenmiş geçmiştir; yeniden çalıştırılmaz.');
  const finished = ['succeeded', 'failed'].includes(String(detail?.status ?? row.status));
  const actions: TaskCardAction[] = [];
  if (live) actions.push(...(planning ? ['cancel'] as const : ['pause', 'cancel'] as const));
  if (!live && !planning && (summary.resumable === true || view.resumable === true)) actions.push('resume');
  if (!finished && !planning && !(row.restoredHistoryOnly || detail?.restoredHistoryOnly)) actions.push('instruct');
  return {
    goal: String(row.goal ?? detail?.goal ?? '').slice(0, 200),
    state, live, activeStep, pendingApproval,
    lastVerified: detail ? lastVerifiedOf(detail) : null,
    progress: total ? `${done}/${total} adım tamamlandı` : '',
    sources: detail ? sourcesOf(detail) : [],
    file: detail ? fileOf(detail) : null,
    failed: (view.failed || []).map((step: Json) => `${String(step.title || step.id)}${step.error ? `: ${String(step.error)}` : ''}`),
    notes, actions
  };
}

const ACTION_LABEL: Record<TaskCardAction, string> = { pause: 'Duraklat', cancel: 'İptal et', resume: 'Sürdür', instruct: 'Talimat ekle' };
export const taskCardActionLabel = (action: TaskCardAction) => ACTION_LABEL[action];

/** Draws the card; onAction receives only the actions the card allows. */
export function renderTaskCard(card: TaskCard, onAction: (action: TaskCardAction) => void | Promise<void>, doc: Document = document): HTMLElement {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', value = '') => { const node = doc.createElement(tag); if (cls) node.className = cls; if (value) node.textContent = value; return node; };
  const root = make('article', 'task-card'); root.setAttribute('aria-label', 'Görev kartı');
  const head = make('header', 'task-card-head');
  head.append(make('strong', 'task-card-goal', card.goal || 'Görev'), make('span', `task-card-state${card.live ? ' is-live' : ''}`, card.state));
  root.append(head);
  const row = (label: string, value: string | Node) => { const line = make('p', 'task-card-row'); line.append(make('span', 'task-card-label', label)); if (typeof value === 'string') line.append(doc.createTextNode(value)); else line.append(value); root.append(line); };
  if (card.progress) row('İlerleme', card.progress);
  if (card.activeStep) row('Şimdi', card.activeStep);
  if (card.pendingApproval.length) row('Onay bekleyen', card.pendingApproval.join(', '));
  if (card.lastVerified) row('Son doğrulanan sonuç', `${card.lastVerified.title}${card.lastVerified.at ? ` · ${card.lastVerified.at}` : ''}`);
  for (const failure of card.failed) row('Hata', failure);
  if (card.sources.length) {
    const list = make('ul', 'task-card-sources');
    for (const url of card.sources) { const item = make('li'); const link = make('a', '', url); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; item.append(link); list.append(item); }
    row('Kaynaklar', list);
  }
  if (card.file) { const link = make('a', '', card.file.name); link.href = card.file.url; link.setAttribute('download', ''); row('Dosya', link); }
  for (const note of card.notes) root.append(make('p', 'task-card-note', note));
  if (card.actions.length) {
    const bar = make('div', 'task-card-actions');
    for (const action of card.actions) {
      const btn = make('button', '', ACTION_LABEL[action]); btn.type = 'button'; btn.dataset.action = action;
      btn.addEventListener('click', async () => { btn.disabled = true; try { await onAction(action); } finally { btn.disabled = false; } });
      bar.append(btn);
    }
    root.append(bar);
  }
  return root;
}
