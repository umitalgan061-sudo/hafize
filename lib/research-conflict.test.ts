import {describe,expect,it} from 'vitest';
import {compareConflictSides,groupOpposingClaims} from './research-agent.ts';

const meta=new Map([
  [1,{credibility:0.9,domain:'tuik.gov.tr',published:'2026-02-01'}],
  [2,{credibility:0.85,domain:'worldbank.org',published:'2026-01-10'}],
  [3,{credibility:0.4,domain:'blog.example',published:'2022-05-01'}],
  [4,{credibility:0.88,domain:'a.org',published:''}],
  [5,{credibility:0.87,domain:'b.org',published:''}],
  [6,{credibility:0.5,domain:'c.com',published:'2026-03-01'}]
]);
describe('conflicting source comparison',()=>{
  it('favours the side every differing signal points to and says why',()=>{
    const r=compareConflictSides([1,2],[3],meta);
    expect(r.favours).toBe('finding');
    expect(r.reason).toContain('daha güvenilir (0,88 / 0,40)');
    expect(r.reason).toContain('daha yeni (2026-02-01 / 2022-05-01)');
    expect(r.reason).toContain('Diğer değer de belirtilmeli');
    expect(compareConflictSides([3],[1,2],meta).favours).toBe('conflict');
  });
  it('stays undecided when signals disagree or do not differ',()=>{
    // More credible but older against less credible but newer.
    const mixed=compareConflictSides([4],[6],new Map([...meta,[4,{credibility:0.88,domain:'a.org',published:'2024-01-01'}]]));
    expect(mixed.favours).toBe('undecided');
    expect(mixed.reason).toContain('farklı yönleri');
    expect(compareConflictSides([4],[5],meta)).toMatchObject({favours:'undecided',reason:expect.stringContaining('belirgin biçimde ayrışmıyor')});
    // Unknown sources count as neutral, never as a win.
    expect(compareConflictSides([9],[10],meta).favours).toBe('undecided');
  });
  it('counts independent domains, not citations from one site',()=>{
    const same=new Map([[1,{credibility:0.7,domain:'x.com',published:''}],[2,{credibility:0.7,domain:'x.com',published:''}],[3,{credibility:0.7,domain:'x.com',published:''}],[4,{credibility:0.7,domain:'y.com',published:''}]]);
    expect(compareConflictSides([1,2,3],[4],same).favours).toBe('undecided');
    const wide=new Map([...same,[2,{credibility:0.7,domain:'z.com',published:''}],[3,{credibility:0.7,domain:'w.com',published:''}]]);
    expect(compareConflictSides([1,2,3],[4],wide)).toMatchObject({favours:'finding',reason:expect.stringContaining('3 bağımsız site')});
  });
  it('merges opposing claims that give the same figure into one conflict',()=>{
    const groups=groupOpposingClaims([
      {text:'Enflasyon 2025 yılında %44 oldu.',sources:[3]},
      {text:'2025 enflasyonu %44 olarak açıklandı.',sources:[5,4]},
      {text:'Enflasyon 2025 yılında %48 oldu.',sources:[6]}
    ]);
    expect(groups).toEqual([
      {text:'2025 enflasyonu %44 olarak açıklandı.',citations:[3,4,5]},
      {text:'Enflasyon 2025 yılında %48 oldu.',citations:[6]}
    ]);
  });
  it('keeps differently worded claims without figures apart and merges identical ones',()=>{
    const groups=groupOpposingClaims([
      {text:'Yasa yürürlükten kaldırıldı.',sources:[2]},
      {text:'Yasa yürürlükten  kaldırıldı',sources:[7]},
      {text:'Yasa hâlâ yürürlükte.',sources:[8]},
      {text:'Fiyat 120 TL.',sources:[9]}
    ]);
    expect(groups.map(g=>g.citations)).toEqual([[2,7],[8],[9]]);
  });
});
