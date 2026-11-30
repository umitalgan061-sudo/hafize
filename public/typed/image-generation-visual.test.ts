import { describe, expect, it } from 'vitest';
import { explicitImageIntent, extractImagePrompt } from './image-intent.ts';
import { hasGeneratedImage, imageVisualState, imageFailureText, standaloneStudioImage } from './image-generation-visual.ts';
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

describe('image studio 3',()=>{
  it('extracts the actual image prompt and does not hijack development or contextual turns',()=>{
    expect(extractImagePrompt('Bana ofiste kırmızı renk sandalye olan bir görsel oluştur')).toBe('ofiste kırmızı renk sandalye olan');
    expect(extractImagePrompt('Generate an image of a chair')).toBe('a chair');
    expect(extractImagePrompt('Bir kedi görseli oluşturabilir misin?')).toBe('kedi');
    expect(extractImagePrompt('Önceki görseli yeniden oluştur')).toBeNull();
    expect(extractImagePrompt('Görsel üretme animasyonunu geliştir')).toBeNull();
    expect(extractImagePrompt('Bana bir görsel oluştur')).toBeNull();
  });
  it('accepts only exact same-origin saved image markdown for the rich result',()=>{
    const url='/api/images/img_0123456789abcdef0123';
    expect(standaloneStudioImage('![Sandalye]('+url+')')).toEqual({url,alt:'Sandalye'});
    expect(standaloneStudioImage('![x](https://example.com/image.png)')).toBeNull();
    expect(standaloneStudioImage('Metin ![x]('+url+')')).toBeNull();
    expect(standaloneStudioImage('![x]('+url+'?bad=1)')).toBeNull();
    expect(imageVisualState({state:'running',label:'Güvenlik denetimi'})).toBe('checking');
    expect(imageVisualState({state:'running',label:'Görsel kaydediliyor'})).toBe('saving');
  });
});

describe('independent image particles',()=>{
  it('creates bounded, deterministic, spatially varied motion vectors and phases',async()=>{
    const {imageParticleField}=await import('./image-generation-visual.ts');
    const field=imageParticleField();
    expect(field).toHaveLength(225);
    expect(imageParticleField()).toEqual(field);
    expect(new Set(field.map(p=>p.delay)).size).toBeGreaterThan(100);
    expect(new Set(field.map(p=>p.dx)).size).toBeGreaterThan(20);
    expect(field.every(p=>Number.isFinite(p.delay)&&p.duration>=3.2&&Math.abs(p.dx)<=9&&Math.abs(p.dy)<=9)).toBe(true);
    expect(imageParticleField(100)).toHaveLength(361);
    expect(imageParticleField(NaN)).toHaveLength(225);
  });
});

describe('compact image studio presentation',()=>{
  it('shares one responsive display width for placeholder and result, without modifying the generated resolution',async()=>{
    const {readFileSync}=await import('node:fs');
    const css=readFileSync(new URL('../image-generation-visual.css',import.meta.url),'utf8');
    expect(css).toContain('.image-generation-stage,.image-studio-result{width:min(100%,var(--ig-display-size,340px))');
    expect(css).toContain('clamp(220px,42svh,340px)');
    expect(css).toContain('clamp(200px,42svh,300px)');
    expect(css).not.toContain('640px');
    expect(css).toContain('object-fit:contain');
    expect(css).toContain('--ig-surface:var(--premium-surface');
  });
});
