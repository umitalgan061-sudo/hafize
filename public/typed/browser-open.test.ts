import { describe, expect, it, vi } from 'vitest';
import { explicitBrowserOpen, openVisibleBrowser, browserOpenAnswer } from './browser-open.ts';
const target = 'https://kentrehberi.ankara.bel.tr/';
describe('visible browser navigation', () => {
  it.each(['Bu linki tarayıcıda açar mısın;\n\n' + target, 'Sadece tarayıcında aç;\n' + target, target + ' yeni sekmede aç', 'Tarayıcında bu linki aç;\n'+target, 'Tarayıcıda bağlantıyı aç '+target, 'Hafize içinde bu sayfayı aç '+target, 'Lütfen kendi tarayıcında bu adresi açabilir misin? '+target, 'Lütfen bu bağlantıyı tarayıcıda açabilir misin? ' + target, 'Open this link in your browser ' + target])('routes direct intent: %s', value => {
    expect(explicitBrowserOpen(value)).toBe(target);
  });
  it.each([target, 'Bu sayfayı incele ' + target, 'Tarayıcıda aç ve verileri çıkar ' + target, 'Tarayıcında bu linki aç ve özetle '+target, 'Tarayıcında bu linki açma '+target, 'Tarayıcıda açma ' + target, '“Tarayıcıda aç ' + target + '”', 'Tarayıcıda aç ' + target + ' https://example.com', 'Tarayıcıda aç javascript:alert(1)', 'Tarayıcıda aç https://user:secret@example.com/', 'Tarayıcıda aç https://', 'Tarayıcıda aç ' + target + '\u202e'])('rejects ambiguous or unsafe intent: %s', value => {
    expect(explicitBrowserOpen(value)).toBeNull();
  });
  it('detaches opener before navigation and reports only a request', () => {
    const tab = { opener: {}, location: { replace: vi.fn(() => expect(tab.opener).toBeNull()) }, close: vi.fn() };
    expect(openVisibleBrowser(target, () => tab)).toBe('requested');
    expect(tab.location.replace).toHaveBeenCalledWith(target);
    expect(browserOpenAnswer(target, 'requested')).toContain('doğrulayamıyorum');
  });
  it('handles popup blocking and navigation failure', () => {
    expect(openVisibleBrowser(target, () => null)).toBe('blocked');
    const close = vi.fn();
    expect(openVisibleBrowser(target, () => ({opener: {}, location: {replace: () => {throw Error('denied');}}, close}))).toBe('failed');
    expect(close).toHaveBeenCalledOnce();
    expect(browserOpenAnswer(target, 'blocked')).toContain(target);
    expect(browserOpenAnswer('https://example.com/a(b)', 'failed')).toContain('a%28b%29');
  });
  it('does not open non-http or credential-bearing targets', () => {
    const open = vi.fn();
    expect(openVisibleBrowser('javascript:alert(1)', open)).toBe('failed');
    expect(openVisibleBrowser('https://user:pass@example.com/', open)).toBe('failed');
    expect(open).not.toHaveBeenCalled();
  });
});
