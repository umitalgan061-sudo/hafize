import type { ToolActivity } from './agent-turn-recovery.ts';

type State = 'queued' | 'generating' | 'complete' | 'error';
export function imageVisualState(activity: ToolActivity): State {
  if (activity.state === 'failure') return 'error';
  if (activity.state === 'success') return 'complete';
  return activity.label === 'Görsel hazırlanıyor' ? 'queued' : 'generating';
}
export function hasGeneratedImage(markdown: string): boolean {
  return /!\[[^\]]*\]\(\/api\/images\/img_[a-f0-9]{20}\)/.test(markdown);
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
  if (code === 'IMAGE_STOPPED') return 'Görsel üretimi durduruldu.';
  return 'Görsel sonucu alınamadı. Yeniden deneyebilirsin.';
}
const labels: Record<State, string> = {
  queued: 'Görsel hazırlanıyor', generating: 'Görsel oluşturuluyor', complete: 'Görsel hazır', error: 'Görsel tamamlanamadı'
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
  const active = state === 'queued' || state === 'generating';
  card.setAttribute('aria-busy', String(active));
  const label = card.querySelector<HTMLElement>('.image-generation-label')!;
  const detail = card.querySelector<HTMLElement>('.image-generation-detail')!;
  const description = state === 'error' ? imageFailureText(activity.error) : state === 'complete' ? 'Sonuç yükleniyor…' : state === 'queued' ? 'İstek hazırlanıyor…' : 'Görsel motorundan sonuç bekleniyor…';
  if (label.textContent !== labels[state]) label.textContent = labels[state];
  if (detail.textContent !== description) detail.textContent = description;
  // The chat renderer displays the actual full-resolution image; never render a duplicate.
  host.hidden = state === 'complete' && hasGeneratedImage(content);
}
export function removeImageGenerationVisual(host: HTMLElement) { host?.replaceChildren(); }
