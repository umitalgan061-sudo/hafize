import { describe, expect, it } from 'vitest';
import { explicitImageIntent } from './image-intent.ts';
import { hasGeneratedImage, imageVisualState, imageFailureText } from './image-generation-visual.ts';
describe('image studio contract', () => {
  it('recognizes standalone generation in Turkish and English', () => {
    expect(explicitImageIntent('Bana bir ofisin içinde kırmızı sandalye görseli üret')).toBe(true);
    expect(explicitImageIntent('Görsel üret: bir dağ gölü')).toBe(true);
    expect(explicitImageIntent('Generate an image of a chair')).toBe(true);
    for (const text of ['Görsel üretme animasyonunu değiştir','Görseli neden üretmedi?', 'GitHub kodunu geliştir', 'görsel üretme', 'Bana bir görsel üretme']) expect(explicitImageIntent(text)).toBe(false);
  });
  it('does not treat waiting as generation or completion as a rendered asset', () => {
    expect(imageVisualState({state:'running',label:'Görsel hazırlanıyor'})).toBe('queued');
    expect(imageVisualState({state:'running',label:'Görsel oluşturuluyor'})).toBe('generating');
    expect(imageVisualState({state:'failure',label:'Kesildi'})).toBe('error');
    expect(hasGeneratedImage('Görsel hazır')).toBe(false);
    expect(hasGeneratedImage('![sandalye](/api/images/img_0123456789abcdef0123)')).toBe(true);
    expect(imageFailureText('STREAM_INTERRUPTED')).toContain('doğrulanamadı');
  });
});
