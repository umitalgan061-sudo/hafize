import {mountWatchManager} from './proactive-watch-ui.ts';
import {mountWatchPush} from './watch-push-ui.ts';
import {taskResultsPollDue,TASK_RESULTS_POLL} from './resource-budget.ts';
// Background work reports here: rule and scheduled-task answers appear in Settings under "Görev
// sonuçları", and a new one raises a toast plus, if the user allows it, a system notification.
// Nothing asks for permission on its own; only the button in the panel does.

export interface TaskResult { readonly id: string; readonly task: string; readonly ok: boolean; readonly content: string; readonly error: string; readonly createdAt: string; readonly readAt: string | null; readonly check?: { readonly state?: unknown; readonly toolsOk?: unknown; readonly toolsFailed?: unknown }; }
/** What stands behind a finished result, in plain Turkish; empty for failures and older results. */
export function checkLabel(result: TaskResult): string {
  if (!result.ok || !result.check) return '';
  const ok = result.check.toolsOk, failed = result.check.toolsFailed;
  const validCount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 10_000;
  if (!validCount(ok) || !validCount(failed)) return '';
  const tools = `${ok} araç başarılı${failed > 0 ? `, ${failed} araç başarısız` : ''}`;
  switch (result.check.state) {
    case 'tool_backed': return ok > 0 ? `Araç sonucuyla desteklendi (${tools}). Yanıtın doğruluğu ayrıca denetlenmedi.` : '';
    case 'answer_only': return ok !== 0 ? '' : failed > 0
      ? `Yalnız model yanıtı: ${failed} araç denemesi başarısız, bilgi doğrulanmadı.`
      : 'Yalnız model yanıtı: araç kullanılmadı, bilgi doğrulanmadı.';
    case 'unbacked_claim': return 'Dikkat: yanıtta araç sonucuyla desteklenmeyen bir iddia var; alttaki doğrulama notunu oku.';
    default: return '';
  }
}

const POLL_MS = TASK_RESULTS_POLL.visibleMs;
// The timer only decides; a request goes out when taskResultsPollDue says so.
const TICK_MS = 15_000;
const NOTICE_ID = /^bildirim-[A-Za-z0-9_-]{1,100}$/;
export function noticeLink(id:unknown):string{return typeof id==='string'&&NOTICE_ID.test(id)?'/?bildirim='+encodeURIComponent(id):'/?bildirim=1';}
export function noticeId(link:unknown):string{if(typeof link!=='string')return '';try{const u=new URL(link,'https://hafize.invalid');const id=u.searchParams.get('bildirim')||'';return u.origin==='https://hafize.invalid'&&u.pathname==='/'&&NOTICE_ID.test(id)?id:'';}catch{return '';}}
// A list of a thousand results was a thousand rows to build and scroll past on a phone.
const SHOWN_AT_FIRST = 20;
const SEEN_KEY = 'hafize.taskResults.seen.v1';
// The owner's "no notices" choice, shared with the Hafize layer (hafize-uyum), which sets it from Settings or the chat.
export const MUTED_KEY = 'hafize.bildirim.kapali';
// As many ids as the worker keeps results (1000), with room to spare. Remembering only 200 of them made every other
// unread result look new again each minute: with a full list that was 800 notices a minute, for ever (2026-11-11).
const MAX_SEEN = 3000;
const ERRORS: Record<string, string> = {
  SCHEDULE_AGENT_RUN_FAILED: 'Görev çalıştırılamadı.',
  SCHEDULE_MODEL_NOT_CONFIGURED: 'Model ayarlı olmadığı için görev çalışmadı.',
  SCHEDULE_AGENT_TASK_CREDENTIAL_BLOCKED: 'Görev metninde parola veya anahtar görüldüğü için durduruldu.',
  SCHEDULE_AGENT_RESULT_CREDENTIAL_BLOCKED: 'Yanıtta parola veya anahtar görüldüğü için gösterilmedi.'
};

/** Short, single-line title for a notification or a list row. */
export function taskTitle(task: unknown, max = 70): string {
  const first = (typeof task === 'string' ? task : '').split(/\r?\n/)[0]?.trim() ?? '';
  if (!first) return 'Arka plan görevi';
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}

export function errorText(code: unknown): string {
  return ERRORS[String(code)] ?? 'Görev tamamlanamadı.';
}

const MAX_IN_ONE_NOTICE = 8;
const MAX_NOTICE_CHARS = 6000;
/** The conversation a group of results is told in: its id (the same on every device), title and what Hafize says. */
export function noticeChat(results: readonly TaskResult[], locale = 'tr-TR'): { id: string; title: string; content: string; ids: string[] } | null {
  if (!results.length) return null;
  const newestFirst = [...results].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const shown = newestFirst.slice(0, MAX_IN_ONE_NOTICE);
  const when = (result: TaskResult) => { const date = new Date(result.createdAt); return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); };
  const body = (result: TaskResult) => (result.ok ? (result.content || 'Görev tamamlandı, yanıt boş.') : `Bu görev tamamlanamadı: ${errorText(result.error)}`).slice(0, MAX_NOTICE_CHARS);
  const one = (result: TaskResult) => `**Görev:** ${taskTitle(result.task, 160)}\n**Ne zaman:** ${when(result)}\n**Sonuç:** ${result.ok ? 'tamamlandı' : 'başarısız'}${checkLabel(result) ? `\n**Dayanak:** ${checkLabel(result)}` : ''}\n\n${body(result)}`;
  const content = shown.length === 1
    ? `Arka planda yürüttüğüm bir görev bitti.\n\n${one(shown[0])}`
    : `Arka planda yürüttüğüm ${results.length} görevin sonucu geldi${results.length > shown.length ? `; en yeni ${shown.length} tanesi aşağıda, hepsi Ayarlar > Görev sonuçları'nda` : ''}.\n\n${shown.map((result, index) => `### ${index + 1}. ${taskTitle(result.task, 80)}\n${one(result)}`).join('\n\n---\n\n')}`;
  return { id: `bildirim-${newestFirst[0].id}`, title: shown.length === 1 ? taskTitle(shown[0].task, 60) : `${results.length} görev sonucu`, content, ids: results.map((result) => result.id) };
}

/** Results newer than what this browser has already announced, oldest first. */
export function newResults(results: readonly TaskResult[], seen: ReadonlySet<string>): TaskResult[] {
  return results.filter((result) => !result.readAt && !seen.has(result.id)).reverse();
}

export function installTaskNotifications(documentRef: Document, root: typeof globalThis = globalThis): (() => void) | null {
  const toast = documentRef.querySelector<HTMLElement>('#toast');
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
    const node = documentRef.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const api = (path: string, init?: RequestInit) => ((root as typeof globalThis & { HafizeAuth?: { fetch: typeof fetch } }).HafizeAuth?.fetch ?? root.fetch.bind(root))(path, init);
  const readSeen = () => { try { return new Set<string>(JSON.parse(root.localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set<string>(); } };
  const writeSeen = (seen: Set<string>) => { try { root.localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-MAX_SEEN))); } catch { /* private mode */ } };
  const muted = () => { try { return root.localStorage.getItem(MUTED_KEY) === '1'; } catch { return false; } };

  let results: TaskResult[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;
  let panel: HTMLElement | null = null;
  let list: HTMLElement | null = null;
  let permissionRow: HTMLElement | null = null;
  let firstLoad = true;
  let disposed=false,refreshing=false,refreshAgain=false;
  const pendingRead=new Set<string>();
  let acknowledging=false;
  let requestedNotice:string|null=null;
  const delivered=new Set<string>();
  let showAll = false;
  let toolbar: HTMLElement | null = null;
  const ask = (message: string): Promise<boolean> => {
    const themed = (root as typeof globalThis & { HafizeAsk?: { confirm(message: string, options?: Record<string, unknown>): Promise<boolean | null> } }).HafizeAsk;
    return themed ? themed.confirm(message, { ok: 'Temizle', danger: true }).then(Boolean) : Promise.resolve(root.confirm(message));
  };
  const renderToolbar = () => {
    if (!toolbar) return;
    toolbar.replaceChildren();
    if (!results.length) return;
    toolbar.append(el('span', 'task-note', `${results.length} sonuç`));
    const clear = el('button', '', 'Tümünü temizle');
    clear.type = 'button';
    clear.addEventListener('click', () => {
      void ask(`${results.length} görev sonucunun hepsi silinsin mi? Bu geri alınamaz.`).then(async (yes) => {
        if (!yes) return;
        const response = await api('/api/task-results', { method: 'DELETE' }).catch(() => null);
        if (!response?.ok) { show('Görev sonuçları temizlenemedi.'); return; }
        results = [];
        showAll = false;
        renderList();
        show('Görev sonuçları temizlendi.');
      });
    });
    toolbar.append(clear);
  };

  const show = (message: string) => {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.remove('hidden');
    root.setTimeout(() => { if (toast.textContent === message) toast.classList.add('hidden'); }, 6000);
  };
  // One notice however many results came in together: the list in Settings has each of them.
  const send = (detail: Record<string, unknown>) => { root.dispatchEvent?.(new CustomEvent('hafize:notice-chat', { detail })); return detail; };
  // Keep failed acknowledgments pending; never discard a result just because its first read write failed.
  const flushRead=async()=>{
    if(acknowledging||disposed||!pendingRead.size)return;
    acknowledging=true;
    const ids=[...pendingRead].slice(0,1000);
    try{
      const response=await api('/api/task-results/read',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});
      if(response.ok)for(const id of ids)pendingRead.delete(id);
    }catch{/* retried on next successful poll */}finally{acknowledging=false;}
  };
  /** The results told in a conversation of their own; true when it was made (or was there already). */
  const tell = (fresh: readonly TaskResult[], open: boolean): boolean => {
    const chat = noticeChat(fresh);
    if (!chat) return false;
    const detail = send({ ...chat, open });
    if (detail.found !== true) return false;
    for(const id of chat.ids){pendingRead.add(id);delivered.add(id);}
    void flushRead();
    return !open||detail.opened===true;
  };
  // No pop-up inside the app: new results become a chat in the list. With the page out of sight and notices allowed,
  // one system notice says so, and a tap on it opens that chat.
  const notify = (fresh: readonly TaskResult[]) => {
    if (!fresh.length) return;
    const made = tell(fresh, false);
    if (!made || muted() || disposed) return;
    if (typeof root.Notification !== 'function' || root.Notification.permission !== 'granted') return;
    if (root.document?.visibilityState === 'visible') return;
    const last = fresh[fresh.length - 1];
    const title = fresh.length > 1 ? `Hafize: ${fresh.length} görev sonucu` : last.ok ? 'Hafize görevi tamamlandı' : 'Hafize görevi başarısız';
    const chat=noticeChat(fresh);
    if(!chat)return;
    // Only generic text on the lock screen; the exact result is resolved inside the authenticated app.
    const options:NotificationOptions={body:'Sonucu görmek için dokun.',tag:'hafize-gorev-sonucu',icon:'/icons/icon-192.png',data:{deepLink:noticeLink(chat.id)}};
    const fallback=()=>{
      if(disposed||muted())return;
      try{const notice=new root.Notification(title,options);notice.onclick=()=>{root.focus();void openFromNotice(chat.id);notice.close();};}catch{/* platform may not support window notifications */}
    };
    const sw=root.navigator?.serviceWorker;
    if(typeof sw?.getRegistration==='function'){
      void sw.getRegistration().then(async registration=>{
        if(disposed||muted())return;
        if(registration?.showNotification)await registration.showNotification(title,options);else fallback();
      }).catch(fallback);
    }else fallback();
  };
  /** A tap on a phone notice: the newest notice chat is opened; when there is none yet, the unread results make one. */
  const openFromNotice = async (id='') => {
    if(disposed)return;
    if(id&&NOTICE_ID.test(id)){
      if(send({id,open:true}).opened===true){requestedNotice=null;return;}
      requestedNotice=id;
      // Never silently open some other conversation when a specific one was requested.
      const resultId=id.slice('bildirim-'.length);
      try{
        const response=await api('/api/task-results');
        if(response.ok){const data=await response.json();if(Array.isArray(data?.results))results=data.results;}
      }catch{/* try again when the app is ready */}
      if(disposed)return;
      const target=results.find(result=>result.id===resultId);
      if(target&&tell([target],true)){requestedNotice=null;renderList();}
      return;
    }
    if (send({ open: true }).opened === true && !results.some((result) => !result.readAt)) return;
    try {
      const response = await api('/api/task-results');
      if (response.ok) { const data = await response.json(); results = Array.isArray(data?.results) ? data.results : results; }
    } catch { /* what is already known is used */ }
    const unread = results.filter((result) => !result.readAt);
    if (unread.length) { tell([...unread].reverse(), true); writeSeen(new Set(results.map((result) => result.id))); renderList(); }
    else send({ open: true });
  };
  const openPanel = () => {
    [...documentRef.querySelectorAll<HTMLElement>('.nav-item')].find((item) => item.textContent?.includes('Ayarlar'))?.click();
    root.setTimeout(() => panel?.scrollIntoView({ block: 'start' }), 300);
  };

  const renderPermission = () => {
    if (!permissionRow) return;
    permissionRow.replaceChildren();
    const support = typeof root.Notification === 'function';
    const state = support ? root.Notification.permission : 'unsupported';
    if (state === 'granted') permissionRow.append(el('span', 'task-note', 'Sistem bildirimleri izinli. Hafize açıkken veya arka planda çalışırken bildirim gönderebilir; tamamen kapalı uygulama için push kaydı gerekir.'));
    else if (state === 'denied') permissionRow.append(el('span', 'task-note', 'Sistem bildirimleri tarayıcıda engelli; açmak için site ayarlarını kullan.'));
    else if (state === 'unsupported') permissionRow.append(el('span', 'task-note', 'Bu tarayıcı sistem bildirimlerini desteklemiyor.'));
    else {
      const ask = el('button', '', 'Sistem bildirimlerini aç');
      ask.type = 'button';
      ask.addEventListener('click', () => { void root.Notification.requestPermission().then(renderPermission); });
      permissionRow.append(ask);
    }
  };
  const renderList = () => {
    if (!list) return;
    renderToolbar();
    list.replaceChildren();
    if (!results.length) { list.append(el('li', 'settings-memory-empty', 'Henüz arka plan görevi çalışmadı.')); return; }
    const visible = showAll ? results : results.slice(0, SHOWN_AT_FIRST);
    for (const result of visible) {
      const item = el('li', result.ok ? 'task-result' : 'task-result is-failed');
      const head = el('div', 'task-result-head');
      const when = new Date(result.createdAt);
      head.append(el('strong', '', taskTitle(result.task)), el('small', '', Number.isNaN(when.getTime()) ? '' : when.toLocaleString('tr-TR')));
      item.append(head);
      // Agent output goes in as plain text, never as markup.
      const body = el('div', 'task-result-body', result.ok ? result.content || 'Görev tamamlandı, yanıt boş.' : errorText(result.error));
      item.append(body);
      const label = checkLabel(result);
      if (label) item.append(el('small', result.check?.state === 'unbacked_claim' ? 'task-result-check is-warning' : 'task-result-check', label));
      if(result.ok&&result.content.trim()){
        const listen=el('button','message-action','Türkçe seslendir');listen.type='button';
        listen.addEventListener('click',()=>documentRef.dispatchEvent(new CustomEvent('hafize:voice-output-speak',{detail:{text:result.content,origin:'task-result'}})));
        const stop=el('button','message-action','Sesi durdur');stop.type='button';
        stop.addEventListener('click',()=>documentRef.dispatchEvent(new Event('hafize:voice-output-stop')));
        const talk=el('button','message-action','Hafize ile sesli görüş');talk.type='button';
        talk.addEventListener('click',()=>{if(tell([result],true))documentRef.dispatchEvent(new Event('hafize:task-voice-talk'));});
        const controls=el('div','settings-actions');controls.append(listen,stop,talk);item.append(controls);
      }
      const remove = el('button', 'task-result-remove', 'Sil');
      remove.type = 'button';
      remove.setAttribute('aria-label', `${taskTitle(result.task)} sonucunu sil`);
      remove.addEventListener('click', () => {
        void api(`/api/task-results/${encodeURIComponent(result.id)}`, { method: 'DELETE' }).then((response) => {
          if (response.ok) { results = results.filter((other) => other.id !== result.id); renderList(); }
        });
      });
      item.append(remove);
      list.append(item);
    }
    if (visible.length < results.length) {
      const more = el('li', 'settings-memory-empty');
      const button = el('button', '', `Kalan ${results.length - visible.length} sonucu göster`);
      button.type = 'button';
      button.addEventListener('click', () => { showAll = true; renderList(); });
      more.append(button);
      list.append(more);
    }
  };

  const refresh = async () => {
    if(disposed||root.navigator?.onLine===false)return;
    if(refreshing){refreshAgain=true;return;}
    refreshing=true;
    try{
    let watchResultsAvailable = true;
    try {
      const response = await api('/api/task-results');
      if (!response.ok) return;
      const data = await response.json();
      watchResultsAvailable = data?.watchResultsAvailable !== false;
      const received: TaskResult[] = Array.isArray(data?.results) ? data.results : [];
      const retained = watchResultsAvailable ? [] : results.filter((result) => result.id.startsWith('res_watch_') && !received.some((item) => item.id === result.id));
      results = [...received, ...retained].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch { return; }
    const seen = readSeen();
    // Results from before this browser ever looked are history, not news.
    const fresh = firstLoad && !root.localStorage.getItem(SEEN_KEY) ? newResults(results.filter((result) => result.id.startsWith('res_watch_')), seen) : newResults(results, seen);
    const historical=firstLoad&&!root.localStorage.getItem(SEEN_KEY);
    firstLoad = false;
    if(disposed)return;
    notify(fresh.filter(result=>!delivered.has(result.id)));
    // Only successfully handed-off, already read, or intentionally historical results are acknowledged locally.
    const remembered=new Set(results.filter(result=>seen.has(result.id)||delivered.has(result.id)||result.readAt||(historical&&!result.id.startsWith('res_watch_'))).map(result=>result.id));
    if(!watchResultsAvailable)for(const id of seen)if(id.startsWith('res_watch_'))remembered.add(id);
    writeSeen(remembered);
    for(const id of delivered)if(!remembered.has(id)&&!pendingRead.has(id))delivered.delete(id);
    void flushRead();
    renderList();
    if(requestedNotice)void openFromNotice(requestedNotice);
    }finally{refreshing=false;if(refreshAgain&&!disposed){refreshAgain=false;void refresh();}}
  };

  const attachPanel = (host: Element) => {
    if (host.querySelector('.task-results')) return;
    panel = el('section', 'settings-panel task-results');
    panel.append(el('h2', '', 'Görev sonuçları'), el('p', '', 'Kuralların ve zamanlanmış görevlerin arka planda ürettiği yanıtlar burada toplanır.'));
    permissionRow = el('div', 'settings-actions');
    toolbar = el('div', 'settings-actions task-results-toolbar');
    list = el('ul', 'settings-memory-list task-result-list');
    panel.append(permissionRow, toolbar, list);
    mountWatchManager(panel,documentRef,api);
    mountWatchPush(panel,documentRef,root,api);
    const voices = host.querySelector('.voice-library');
    const anchor = voices ?? host.querySelector('.settings-panel');
    if (anchor?.nextSibling) host.insertBefore(panel, anchor.nextSibling); else host.append(panel);
    renderPermission();
    renderList();
  };
  const host = documentRef.querySelector('.settings-workspace');
  let watcher: MutationObserver | null = null;
  if (host) attachPanel(host);
  else if (typeof root.MutationObserver === 'function') {
    // settings-workspace.ts builds its page while the app starts; watch once, then stop.
    watcher = new root.MutationObserver(() => {
      const found = documentRef.querySelector('.settings-workspace');
      if (found) { watcher?.disconnect(); watcher = null; attachPanel(found); }
    });
    watcher.observe(documentRef.documentElement, { childList: true, subtree: true });
  }

  const isHidden=()=>documentRef.visibilityState==='hidden';
  let hiddenSince:number|null=isHidden()?Date.now():null;
  let lastPollAt=0;
  const poll=()=>{lastPollAt=Date.now();void refresh();};
  poll();
  timer = setInterval(() => { if(taskResultsPollDue(hiddenSince,lastPollAt,Date.now()))poll(); }, Math.min(TICK_MS,POLL_MS));
  // Opened by a tap on a notice: from the service worker when the app was already open, from the address when not.
  const onWorkerNotice=(event:MessageEvent)=>{if(event.data?.type==='hafize:push-open')void openFromNotice(noticeId(event.data.deepLink));else if(event.data?.type==='hafize:task-results-refresh')void refresh();};
  const onReady=()=>{poll();};
  const onVisible=()=>{if(isHidden()){hiddenSince??=Date.now();return;}hiddenSince=null;poll();};
  root.navigator?.serviceWorker?.addEventListener?.('message',onWorkerNotice);
  root.addEventListener?.('hafize:chat-ready',onReady);
  root.addEventListener?.('online',onReady);
  documentRef.addEventListener?.('visibilitychange',onVisible);
  try {
    const url = new URL(root.location.href);
    if (url.searchParams.has('bildirim')) {
      const target=noticeId(url.pathname+url.search);
      url.searchParams.delete('bildirim');
      root.history?.replaceState?.(null, '', `${url.pathname}${url.search}${url.hash}`);
      void openFromNotice(target);
    }
  } catch { /* no address to read, as in a test */ }
  return () => { disposed=true;if (timer) clearInterval(timer); watcher?.disconnect(); panel?.remove();root.navigator?.serviceWorker?.removeEventListener?.('message',onWorkerNotice);root.removeEventListener?.('hafize:chat-ready',onReady);root.removeEventListener?.('online',onReady);documentRef.removeEventListener?.('visibilitychange',onVisible); };
}

const api = Object.freeze({ checkLabel, errorText, installTaskNotifications, newResults, noticeChat, taskTitle, MUTED_KEY });
(globalThis as typeof globalThis & { HafizeTaskNotifications?: unknown }).HafizeTaskNotifications = api;
if (typeof document !== 'undefined') {
  const start = () => installTaskNotifications(document, globalThis);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
