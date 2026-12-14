type HealthPayload = {
  status?: string;
  readiness?: {
    state?: 'ready' | 'degraded' | 'blocked' | 'unknown';
    releaseable?: boolean;
    components?: Record<string, 'ready' | 'warning' | 'blocked' | 'unknown'>;
    summary?: { total?: number; ready?: number; warning?: number; blocked?: number; unknown?: number };
  };
};

const CARD_ID = 'systemReadinessCard';
const REFRESH_MS = 60_000;
const FETCH_TIMEOUT_MS = 8_000;

const labels: Record<string, string> = {
  auth: 'Kimlik doğrulama',
  pwa: 'PWA',
  skills: 'Ajanlar / Skills',
  memory: 'Bellek',
  schedule: 'Görev zamanlama',
  connectors: 'Bağlantılar',
  model: 'Model',
  release: 'Sürüm'
};

const stateLabels: Record<string, string> = {
  ready: 'Hazır',
  warning: 'Uyarı',
  degraded: 'Kısmen hazır',
  blocked: 'Engelli',
  unknown: 'Bilinmiyor'
};

const make = <K extends keyof HTMLElementTagNameMap>(documentRef: Document, tag: K, className?: string, value?: string): HTMLElementTagNameMap[K] => {
  const node = documentRef.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
};

async function fetchHealth(signal?: AbortSignal): Promise<HealthPayload> {
  const response = await fetch('/api/health', { method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store', signal });
  if (!response.ok) throw new Error('HEALTH_HTTP_' + response.status);
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object') throw new Error('HEALTH_INVALID_RESPONSE');
  return data as HealthPayload;
}

function mount(documentRef: Document = document, root: Window = window) {
  const rail = documentRef.querySelector<HTMLElement>('.utility-rail');
  if (!rail || documentRef.getElementById(CARD_ID)) return null;

  const card = make(documentRef, 'section', 'utility-card system-readiness-card');
  card.id = CARD_ID;
  card.setAttribute('aria-labelledby', 'systemReadinessTitle');

  const head = make(documentRef, 'div', 'utility-head system-readiness-head');
  head.append(make(documentRef, 'span', 'mini-icon', '◈'));
  head.append(make(documentRef, 'strong', '', 'Sistem sağlığı'));

  const copy = make(documentRef, 'button', 'mini-btn', 'Raporu kopyala');
  copy.type = 'button';
  copy.setAttribute('aria-label', 'Sistem sağlık özetini panoya kopyala');
  const refresh = make(documentRef, 'button', 'mini-btn', 'Yenile');
  refresh.type = 'button';
  refresh.setAttribute('aria-label', 'Sistem sağlığı durumunu yenile');
  head.append(copy, refresh);

  const title = make(documentRef, 'span', 'system-readiness-title', 'Hafize çalışma durumu');
  title.id = 'systemReadinessTitle';
  title.hidden = true;

  const summary = make(documentRef, 'div', 'system-readiness-summary');
  summary.setAttribute('aria-live', 'polite');
  const status = make(documentRef, 'span', 'system-readiness-state', 'Kontrol ediliyor…');
  const counts = make(documentRef, 'span', 'system-readiness-counts', '');
  summary.append(status, counts);

  const list = make(documentRef, 'div', 'system-readiness-list');
  list.setAttribute('role', 'list');

  const timestamp = make(documentRef, 'div', 'system-readiness-time', '');
  let lastPayload: HealthPayload | null = null;
  const error = make(documentRef, 'div', 'system-readiness-error', '');
  error.setAttribute('role', 'alert');

  card.append(head, title, summary, list, timestamp, error);
  rail.append(card);

  let timer = 0;
  let controller: AbortController | null = null;
  let destroyed = false;
  let lastSuccessAt=0;

  const render = (payload: HealthPayload) => {
    lastPayload = payload;
    lastSuccessAt=Date.now();
    const readiness = payload.readiness;
    const state = readiness?.state || 'unknown';
    status.textContent = stateLabels[state] || 'Bilinmiyor';
    status.dataset.state = state;
    const s = readiness?.summary || {};
    counts.textContent = [s.ready || 0, s.warning || 0, s.blocked || 0, s.unknown || 0].join(' / ');
    list.replaceChildren();
    for (const [key, value] of Object.entries(readiness?.components || {})) {
      const row = make(documentRef, 'div', 'system-readiness-row');
      row.setAttribute('role', 'listitem');
      const name = make(documentRef, 'span', 'system-readiness-name', labels[key] || key);
      const badge = make(documentRef, 'span', 'system-readiness-badge', stateLabels[value] || value);
      badge.dataset.state = value;
      row.append(name, badge);
      list.append(row);
    }
    timestamp.textContent = 'Son kontrol: ' + new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
    error.textContent = '';
  };

  const reportError = (message: string) => {
    status.textContent = 'Kontrol başarısız';
    status.dataset.state = 'blocked';
    error.textContent = message;
    if(lastSuccessAt)timestamp.textContent='Son başarılı kontrol: '+new Intl.DateTimeFormat('tr-TR',{hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(lastSuccessAt))+' — önceki sonuç';
  };

  const refreshHealth = async () => {
    if (destroyed) return;
    controller?.abort();
    const current=new AbortController();controller=current;
    const timeout = root.setTimeout(() => current.abort(), FETCH_TIMEOUT_MS);
    refresh.disabled = true;
    try {
      const payload = await fetchHealth(current.signal);
      if(!destroyed&&controller===current&&!current.signal.aborted)render(payload);
    } catch {
      if(!destroyed&&controller===current)reportError('Sistem sağlık bilgisi alınamadı.');
    } finally {
      root.clearTimeout(timeout);
      if(!destroyed&&controller===current)refresh.disabled = false;
    }
  };

  copy.addEventListener('click', async () => {
    const readiness = lastPayload?.readiness;
    if (!readiness) { error.textContent = 'Önce sistem sağlığı kontrol edilmeli.'; return; }
    const lines = Object.entries(readiness.components || {}).map(([key, value]) => (labels[key] || key) + ': ' + (stateLabels[value] || value));
    const report = ['Hafize sistem sağlığı: ' + (stateLabels[readiness.state || 'unknown'] || 'Bilinmiyor'), ...lines].join('\n');
    try {
      await navigator.clipboard.writeText(report.slice(0, 4000));
      error.textContent = 'Güvenli özet panoya kopyalandı.';
    } catch {
      error.textContent = 'Rapor panoya kopyalanamadı.';
    }
  });
  refresh.addEventListener('click', refreshHealth);
  void refreshHealth();
  const onVisible=()=>{if(!documentRef.hidden)void refreshHealth();};
  documentRef.addEventListener('visibilitychange',onVisible);
  timer = root.setInterval(()=>{if(!documentRef.hidden)void refreshHealth();}, REFRESH_MS);

  return Object.freeze({
    refresh: refreshHealth,
    destroy: () => {
      destroyed = true;
      controller?.abort();
      root.clearInterval(timer);
      documentRef.removeEventListener('visibilitychange',onVisible);
      card.remove();
    }
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { void mount(); }, { once: true });
  else void mount();
}
