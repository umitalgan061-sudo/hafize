import type { ToolActivity } from './agent-turn-recovery.ts';

type State = 'queued' | 'checking' | 'generating' | 'saving' | 'complete' | 'error';
export function imageVisualState(activity: ToolActivity): State {
  if (activity.state === 'failure') return 'error';
  if (activity.state === 'success') return 'complete';
  if (activity.label === 'Görsel hazırlanıyor') return 'queued';
  if (activity.label === 'Güvenlik denetimi') return 'checking';
  if (activity.label === 'Görsel kaydediliyor') return 'saving';
  return 'generating';
}
export function hasGeneratedImage(markdown: string): boolean {
  return /!\[[^\]]*\]\(\/api\/images\/img_[a-f0-9]{20}\)/.test(markdown);
}
export function standaloneStudioImage(markdown: unknown): { url: string; alt: string } | null {
  if (typeof markdown !== 'string') return null;
  const match = markdown.trim().match(/^!\[([^\]\r\n]*)\]\((\/api\/images\/img_[a-f0-9]{20})\)$/);
  return match?.[2] ? { url: match[2], alt: match[1] || 'Üretilen görsel' } : null;
}
export function imageFailureText(code?: string): string {
  if (code === 'IMAGE_PROMPT_UNSAFE' || code === 'IMAGE_CONTENT_FILTERED') return 'Görsel isteği güvenlik denetiminden geçmedi.';
  if (code === 'NVIDIA_NOT_CONFIGURED') return 'Görsel üretim sağlayıcısı yapılandırılmamış.';
  if (code === 'IMAGE_PROVIDER_AUTH_FAILED') return 'Görsel sağlayıcısına erişim yetkisi doğrulanamadı.';
  if (code === 'IMAGE_REQUEST_INVALID' || code === 'INVALID_IMAGE_PROMPT') return 'Görsel isteği sağlayıcı tarafından kabul edilmedi.';
  if (code === 'IMAGE_PROVIDER_RATE_LIMITED') return 'Görsel sağlayıcısının istek sınırına ulaşıldı. Daha sonra tekrar dene.';
  if (code === 'IMAGE_PROVIDER_UNAVAILABLE') return 'Görsel sağlayıcısı geçici olarak yanıt vermiyor. Yeniden deneyebilirsin.';
  if (code === 'IMAGE_PROVIDER_TIMEOUT') return 'Görsel sağlayıcısı zamanında yanıt vermedi. Sonuç doğrulanamadı.';
  if (code === 'RUN_INTERRUPTED' || code === 'STREAM_INTERRUPTED') return 'Bağlantı kesildi; görselin tamamlandığı doğrulanamadı.';
  if (code === 'IMAGE_STORAGE_FAILED') return 'Görsel üretildi ancak sunucuya kaydedilemedi.';
  if (code === 'IMAGE_GENERATION_INVALID_FORMAT' || code === 'IMAGE_PROVIDER_INVALID_RESPONSE') return 'Görsel sağlayıcısı geçerli bir görsel döndürmedi.';
  if (code === 'TOOL_TIMEOUT') return 'Görsel üretimi zaman sınırını aştı.';
  if (code === 'IMAGE_STOPPED') return 'Görsel üretimi durduruldu.';
  return 'Görsel sonucu alınamadı. Yeniden deneyebilirsin.';
}
const labels: Record<State, string> = {
  queued: 'Görsel hazırlanıyor', checking: 'Güvenlik denetimi', generating: 'Görsel oluşturuluyor', saving: 'Görsel kaydediliyor', complete: 'Görsel hazır', error: 'Görsel tamamlanamadı'
};

export function mountImageGenerationVisual(host: HTMLElement, activity: ToolActivity, content = '') {
  if (!host) return;
  const state = imageVisualState(activity);
  let card = host.querySelector<HTMLElement>('.image-generation-visual');
  if (!card) {
    card = document.createElement('section');
    card.className = 'image-generation-visual';
    card.innerHTML = '<div class="image-generation-preview" aria-hidden="true"><div class="image-generation-haze"></div><div class="image-generation-grain"></div><div class="image-generation-wave"></div><span class="image-generation-size">1024 × 1024</span></div><div class="image-generation-caption" role="status" aria-live="polite"><span class="image-generation-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span><div><strong class="image-generation-label"></strong><span class="image-generation-detail"></span></div></div>';
    host.replaceChildren(card);
  }
  card.dataset.state = state;
  const active = state !== 'complete' && state !== 'error';
  card.setAttribute('aria-busy', String(active));
  const label = card.querySelector<HTMLElement>('.image-generation-label')!;
  const detail = card.querySelector<HTMLElement>('.image-generation-detail')!;
  const description = state === 'error' ? imageFailureText(activity.error) : state === 'complete' ? 'Sonuç yükleniyor…' : state === 'queued' ? 'İstek hazırlanıyor…' : state === 'checking' ? 'İstek güvenlik denetiminden geçiyor…' : state === 'saving' ? 'Üretilen dosya kaydediliyor…' : 'Görsel motorundan sonuç bekleniyor…';
  if (label.textContent !== labels[state]) label.textContent = labels[state];
  if (detail.textContent !== description) detail.textContent = description;
  // The chat renderer displays the actual full-resolution image; never render a duplicate.
  host.hidden = state === 'complete' && hasGeneratedImage(content);
}
export function removeImageGenerationVisual(host: HTMLElement) { host?.replaceChildren(); }

/** Render exactly one verified same-origin studio image; no duplicate or remote preview requests. */
export function createStudioImageResult(doc: Document, markdown: string): HTMLElement | null {
  const result = standaloneStudioImage(markdown);
  if (!result) return null;
  const figure = doc.createElement('figure');
  figure.className = 'image-studio-result';
  figure.dataset.loadState = 'loading';
  const frame = doc.createElement('div');
  frame.className = 'image-studio-frame image-generation-preview';
  const haze = doc.createElement('div'); haze.className = 'image-generation-haze';
  const grain = doc.createElement('div'); grain.className = 'image-generation-grain';
  const wave = doc.createElement('div'); wave.className = 'image-generation-wave';
  const open = doc.createElement('a');
  open.className = 'image-studio-open'; open.href = result.url;
  open.target = '_blank'; open.rel = 'noopener noreferrer'; open.setAttribute('aria-label', 'Görseli tam boyutta aç');
  const img = doc.createElement('img'); img.alt = result.alt;
  img.width = 1024; img.height = 1024; img.decoding = 'async';
  open.append(img);
  frame.append(haze, grain, wave, open);
  const caption = doc.createElement('figcaption'); caption.className = 'image-studio-caption';
  const status = doc.createElement('span'); status.className = 'image-studio-status'; status.setAttribute('role', 'status');
  status.textContent = 'Görsel yükleniyor…';
  const actions = doc.createElement('div'); actions.className = 'image-studio-actions';
  const download = doc.createElement('a'); download.href = result.url + '?download=1'; download.textContent = 'İndir'; download.hidden = true;
  download.setAttribute('aria-label', 'Orijinal görsel dosyasını indir');
  const full = doc.createElement('a'); full.href = result.url; full.target = '_blank'; full.rel = 'noopener noreferrer'; full.textContent = 'Tam boyut'; full.hidden = true;
  const retry = doc.createElement('button'); retry.type = 'button'; retry.textContent = 'Tekrar yükle'; retry.hidden = true;
  actions.append(download, full, retry); caption.append(status, actions); figure.append(frame, caption);
  let attempt = 0;
  const settle = (state: 'ready' | 'error') => {
    figure.dataset.loadState = state;
    const ready = state === 'ready';
    status.textContent = ready ? (img.naturalWidth && img.naturalHeight ? img.naturalWidth + ' × ' + img.naturalHeight : 'Görsel hazır') : 'Görsel dosyası yüklenemedi; sunucuda artık bulunmuyor olabilir.';
    download.hidden = !ready; full.hidden = !ready; retry.hidden = ready;
  };
  img.addEventListener('load', () => {
    const current = attempt;
    Promise.resolve(typeof img.decode === 'function' ? img.decode() : undefined).catch(() => {}).then(() => {
      if (current === attempt && img.complete && img.naturalWidth > 0) settle('ready');
    });
  });
  img.addEventListener('error', () => settle('error'));
  retry.addEventListener('click', () => {
    attempt++; figure.dataset.loadState = 'loading'; status.textContent = 'Görsel yeniden yükleniyor…'; retry.hidden = true;
    img.src = result.url + '?retry=' + attempt;
  });
  img.src = result.url;
  return figure;
}
