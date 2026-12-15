import {describe,it,expect} from 'vitest';
import {browserResearchIntent,safeResultUrl,addReadEvidence,citedResearchTabs,staleStayUrl,istanbulDate} from './browser-research-tabs.ts';
const origin='https://hafize-free.onrender.com';
describe('research results to browser tabs',()=>{
  it.each([
    "Bana Eskişehir'de en ucuz otelleri bulup yan yana sekmelerde aç",
    "Ankara'daki evleri araştır ve ayrı ayrı sekmelerde aç",
    "En uygun ekran kartlarını bul ve ayrı sekmelerde açar mısın?"
  ])('recognizes explicit requests: %s',s=>expect(browserResearchIntent(s)).toBe(true));
  it.each([
    'Otelleri bul ve sekmelerde açma',
    'Otelleri araştır',
    'Otelleri bul ve harici sekmelerde aç',
    'Örnek: otelleri bulup sekmelerde aç',
    'Nasıl otelleri bulup sekmelerde aç',
    '"Otelleri bulup sekmelerde aç"',
    'Otelleri bulup sekmelerde aç dediğimde ne olur?'
  ])('does not activate navigation: %s',s=>expect(browserResearchIntent(s)).toBe(false));
  it('requires matching guarded read evidence and preserves final answer order',()=>{
    const evidence=new Set<string>();
    for(const url of ['https://example.com/a','https://example.com/b','https://example.org/c','https://example.net/d'])addReadEvidence(evidence,{url},origin);
    const answer='[B](https://example.com/b) [Fake](https://example.com/fake) [A](https://example.com/a) https://example.com/b [C](https://example.org/c) [D](https://example.net/d)';
    expect(citedResearchTabs(answer,evidence,origin)).toEqual(['https://example.com/b','https://example.com/a','https://example.org/c']);
    expect(citedResearchTabs(answer,new Set(),origin)).toEqual([]);
    expect(citedResearchTabs('[different](https://example.com/a?x=2)',evidence,origin)).toEqual([]);
  });
  it.each(['http://example.com','https://127.0.0.1','https://a.internal','https://hafize-free.onrender.com','https://user:password@example.com','https://example.com/?token=secret','https://example.com/#private'])('rejects unsafe or sensitive addresses %s',url=>expect(safeResultUrl(url,origin)).toBeNull());
  it('bounds accumulated evidence',()=>{
    const evidence=new Set<string>();
    for(let i=0;i<100;i++)addReadEvidence(evidence,{url:'https://example.com/'+i},origin);
    expect(evidence.size).toBe(24);
  });
});

it('rejects past stay URLs even if read evidence was received',()=>{
 const today='2026-12-15';
 const past='https://example.com/search?checkin=2024-12-20&checkout=2024-12-21';
 const future='https://example.com/search?checkin=2026-12-20&checkout=2026-12-21';
 expect(staleStayUrl(past,today)).toBe(true);
 expect(staleStayUrl(future,today)).toBe(false);
 expect(citedResearchTabs(past+' '+future,new Set([past,future]),origin,today)).toEqual([future]);
 expect(istanbulDate(new Date('2026-12-14T21:30:00Z'))).toBe(today);
});
