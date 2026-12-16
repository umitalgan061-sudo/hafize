import { describe, expect, it } from 'vitest';
import { createResearchAgent, numbersSupported, numericConflict, selectPassages, settleResearchTasks } from './research-agent.ts';
import { formatCitation, parseArxivAtom, scoreCredibility } from './research-sources.ts';

describe('research helpers', () => {
  it('detects numeric conflicts but ignores years and close values', () => {
    expect(numericConflict('Nüfus 85,3 milyon.', 'Nüfus 79 milyon.')).toBe(true);
    expect(numericConflict('Nüfus 85,3 milyon.', 'Nüfus 85,4 milyon.')).toBe(false);
    expect(numericConflict('2024 yılında açıldı.', '2023 yılında açıldı.')).toBe(false);
  });

  it('picks the passages that share terms with the question', () => {
    const text = ['Giriş paragrafı burada yer alıyor ve konu dışı bilgiler içeriyor.', 'Ankara Türkiye’nin başkentidir ve 1923’ten beri başkenttir, nüfusu yaklaşık beş milyondur.', 'Başka bir alakasız paragraf hava ve iklim üzerine konuşuyor uzun uzun.'].join('\n');
    expect(selectPassages(text, 'Türkiye’nin başkenti neresi?', 1)[0]).toContain('başkentidir');
  });

  it('parses arXiv feeds, scores credibility and formats citations', () => {
    const atom = '<feed><entry><id>http://arxiv.org/abs/1234.5678v1</id><published>2024-02-01T00:00:00Z</published><title>Deep Thing</title><summary>About things.</summary><author><name>Ada L.</name></author></entry></feed>';
    const [paper] = parseArxivAtom(atom, '2026-10-23T00:00:00Z');
    expect(paper).toMatchObject({ url: 'https://arxiv.org/abs/1234.5678v1', title: 'Deep Thing', authors: ['Ada L.'] });
    expect(scoreCredibility({ url: 'https://www.tuik.gov.tr/x' }).score).toBeGreaterThan(scoreCredibility({ url: 'https://someone.blogspot.com/x' }).score);
    const entry = { n: 1, url: 'https://example.org/a', title: 'Başlık', published: '2025-03-01', accessedAt: '2026-10-23T10:00:00Z' };
    expect(formatCitation('apa', entry)).toBe('example.org. (2025). Başlık. example.org. https://example.org/a');
    expect(formatCitation('ieee', entry)).toContain('[1] example.org, "Başlık,"');
  });
});

describe('research agent pipeline', () => {
  it('builds a cited report with clustered claims and conflicts', async () => {
    const webTools = {
      search: async () => ({ provider: 'Test', results: [
        { url: 'https://www.tuik.gov.tr/nufus', title: 'TÜİK nüfus', snippet: 'Türkiye nüfusu 85,3 milyon' },
        { url: 'https://blog.example.com/nufus', title: 'Blog', snippet: 'Türkiye nüfusu 79 milyon' }
      ] }),
      wikipedia: async () => { throw new Error('offline'); },
      news: async () => ({ items: [] })
    };
    const sources = {
      arxiv: async () => [], crossref: async () => [], pubmed: async () => [],
      extract: async (url: string) => ({
        url, title: url.includes('tuik') ? 'TÜİK nüfus' : 'Blog', description: '', published: '', author: '', structuredData: [], claimReviews: [], tables: [], images: [], paywall: false, truncated: false,
        mainText: url.includes('tuik') ? 'Türkiye nüfusu 2024 sonunda 85,3 milyon kişi olarak açıklandı.' : 'Bir bloga göre Türkiye nüfusu 79 milyon kişidir.'
      })
    };
    const models = {
      chatJson: async ({ purpose }: { purpose?: string }) => (purpose === 'research.plan' ? { queries: [] } : {
        claims: [
          { text: 'Türkiye nüfusu 85,3 milyondur.', sources: [1], stance: 'supports' },
          { text: 'Türkiye nüfusu 79 milyondur.', sources: [2], stance: 'contradicts' }
        ],
        gaps: ['İl bazında dağılım yok.'],
        summary: 'Uydurma bilgi [99].'
      }),
      embed: async () => null
    };
    const agent = createResearchAgent({ webTools, sources: sources as never, models: models as never });
    const report = await agent.run({ question: 'Türkiye nüfusu kaç milyon?', depth: 'quick' });
    expect(report.sources.map((source) => source.n)).toEqual([1, 2]);
    expect(report.findings[0]).toMatchObject({ text: 'Türkiye nüfusu 85,3 milyondur.', citations: [1] });
    expect(report.findings[0]!.conflicts).toHaveLength(1);
    expect(report.findings[0]!.conflicts[0]?.citations).toEqual([2]);
    expect(report.findings[0]!.conflicts[0]?.comparison.favours).toMatch(/^(finding|conflict|undecided)$/);
    expect(report.executiveSummary).toContain(report.findings[0]!.conflicts[0]!.comparison.reason);
    expect(report.executiveSummary).not.toContain('[99]');expect(report.executiveSummary).toContain('[2]');
    expect(report.bibliography.apa).toHaveLength(2);
    expect(report.engines.find((engine) => engine.engine === 'wikipedia')?.error).toBeTruthy();
  });
});

it('finds information near the end of an uninterrupted long paragraph',()=>{const text='alakasız kelime '.repeat(300)+' Ankara başkent özgün kanıt belgesi.';expect(selectPassages(text,'Ankara başkent özgün kanıt',1)[0]).toContain('özgün kanıt');});

it('keeps research fan-out bounded, preserves order and records failures',async()=>{let active=0,peak=0;const rows=await settleResearchTasks([0,1,2,3,4,5,6],async n=>{active++;peak=Math.max(peak,active);await Promise.resolve();active--;if(n===2)throw Error('offline');return n*2;},undefined,3);expect(peak).toBe(3);expect(rows[2]?.status).toBe('rejected');expect(rows[6]).toEqual({status:'fulfilled',value:12});});
it('does not start additional research calls after cancellation',async()=>{const controller=new AbortController();const started:number[]=[];await expect(settleResearchTasks([1,2,3,4],async n=>{started.push(n);controller.abort();return n;},controller.signal,1)).rejects.toMatchObject({name:'AbortError'});expect(started).toEqual([1]);});

it('accepts a numeric claim only when the cited text holds the same figures', () => {
  expect(numbersSupported('Türkiye nüfusu 85,3 milyondur.', 'Türkiye nüfusu 2024 sonunda 85,3 milyon kişi olarak açıklandı.')).toBe(true);
  expect(numbersSupported('Türkiye nüfusu 85,3 milyondur.', 'Population reached 85.3 million in 2024.')).toBe(true);
  expect(numbersSupported('Türkiye nüfusu 85,3 milyondur.', 'Population: 85.3M (2024).')).toBe(true);
  expect(numbersSupported('İşsizlik yüzde 9,1 oldu.', 'Unemployment was 9.1% last quarter.')).toBe(true);
  expect(numbersSupported('Türkiye nüfusu 90 milyondur.', 'Türkiye nüfusu 85,3 milyon kişi.')).toBe(false);
  expect(numbersSupported('Ankara başkenttir.', 'Hiç sayı yok.')).toBe(true);
  expect(numbersSupported('Ankara 1923 yılında başkent oldu.', 'Ankara başkenttir.')).toBe(true);
});

it('drops citations that do not hold the claimed figure and reports unverifiable claims', async () => {
  const webTools = {
    search: async () => ({ provider: 'Test', results: [
      { url: 'https://www.tuik.gov.tr/nufus', title: 'TÜİK nüfus', snippet: 'Türkiye nüfusu 85,3 milyon' },
      { url: 'https://haber.example.com/nufus', title: 'Haber', snippet: 'Nüfus açıklandı' }
    ] }),
    wikipedia: async () => ({ results: [] }),
    news: async () => ({ items: [] })
  };
  const sources = {
    arxiv: async () => [], crossref: async () => [], pubmed: async () => [],
    extract: async (url: string) => ({
      url, title: url.includes('tuik') ? 'TÜİK nüfus' : 'Haber', description: '', published: '', author: '', structuredData: [], claimReviews: [], tables: [], images: [], paywall: false, truncated: false,
      mainText: url.includes('tuik') ? 'Türkiye nüfusu 2024 sonunda 85,3 milyon kişi olarak açıklandı.' : 'TÜİK yeni nüfus verilerini açıkladı, ayrıntılar bültende.'
    })
  };
  const models = {
    chatJson: async ({ purpose }: { purpose?: string }) => (purpose === 'research.plan' ? { queries: [] } : {
      claims: [
        { text: 'Türkiye nüfusu 85,3 milyondur.', sources: [1, 2], stance: 'supports' },
        { text: 'İstanbul nüfusu 16 milyondur.', sources: [1, 2], stance: 'supports' },
        { text: 'TÜİK nüfus verilerini açıkladı.', sources: [2], stance: 'neutral' }
      ],
      gaps: [], summary: ''
    }),
    embed: async () => null
  };
  const agent = createResearchAgent({ webTools: webTools as never, sources: sources as never, models: models as never });
  const report = await agent.run({ question: 'Türkiye nüfusu kaç milyon?', depth: 'quick' });
  const texts = report.findings.map((finding) => finding.text);
  expect(texts).not.toContain('İstanbul nüfusu 16 milyondur.');
  expect(report.findings.find((finding) => finding.text.startsWith('Türkiye nüfusu'))?.citations).toEqual([1]);
  expect(texts).toContain('TÜİK nüfus verilerini açıkladı.');
  expect(report.gaps.some((gap) => gap.includes('1 sayısal iddia'))).toBe(true);
  // Even when an embedding groups the two remaining claims, the nonnumeric article
  // must not lend its citation or credibility to the lead population figure.
  const clustered = createResearchAgent({ webTools: webTools as never, sources: sources as never,
    models: { ...models, embed: async () => ({ vectors: [[1, 0], [1, 0]] }) } as never });
  const merged = await clustered.run({ question: 'Türkiye nüfusu kaç milyon?', depth: 'quick' });
  expect(merged.findings).toHaveLength(1);
  expect(merged.findings[0]?.citations).toEqual([1]);
});

it('preserves magnitudes, signs and percentages across Turkish and English sources', () => {
  expect(numbersSupported('Nüfus 85 milyon.', '85 kişi')).toBe(false);
  expect(numbersSupported('Nüfus 85 milyon.', '85 bin kişi')).toBe(false);
  expect(numbersSupported('Nüfus 85 milyon.', '85,000,000 people')).toBe(true);
  expect(numbersSupported('Yüzde 7 büyüdü.', '7 kişi')).toBe(false);
  expect(numbersSupported('Değişim %-7,5.', 'Growth +7.5%.')).toBe(false);
  expect(numbersSupported('Değişim %-7,5.', 'Change −7.5%.')).toBe(true);
  expect(numbersSupported('Toplam 1.234,50.', 'Total 1,234.50.')).toBe(true);
  expect(numericConflict('Önce 90 sonra 85 milyon.', 'Önce 90 sonra 50 milyon.')).toBe(true);
});


it('preserves all citations but does not boost confidence for verbatim syndicated sources',async()=>{const body='Türkiye nüfusu 85,3 milyon kişi olarak açıklandı. Bu veri aynı kurumun yayımladığı tek açıklamanın tamamından alınmıştır ve diğer sitelerde aynen kopyalanmıştır.';const build=async(count:number)=>{const webTools={search:async()=>({provider:'Test',results:Array.from({length:count},(_,i)=>({url:'https://mirror'+i+'.example.org/nufus',title:'Nüfus duyurusu',snippet:'Türkiye nüfusu 85,3 milyon'}))}),wikipedia:async()=>({results:[]}),news:async()=>({items:[]})};const sources={arxiv:async()=>[],crossref:async()=>[],pubmed:async()=>[],extract:async(url:string)=>({url,title:'Nüfus duyurusu',description:'',published:'',author:'',structuredData:[],claimReviews:[],tables:[],images:[],paywall:false,truncated:false,mainText:body})};const models={chatJson:async({purpose}:{purpose?:string})=>purpose==='research.plan'?{queries:[]}:{claims:[{text:'Türkiye nüfusu 85,3 milyondur.',sources:Array.from({length:count},(_,i)=>i+1),stance:'supports'}],gaps:[]},embed:async()=>null};return createResearchAgent({webTools,sources:sources as never,models:models as never}).run({question:'Türkiye nüfusu kaç milyon?',depth:'quick'});};const one=await build(1),many=await build(3);expect(many.findings[0]?.citations).toEqual([1,2,3]);expect(many.findings[0]?.confidence).toBe(one.findings[0]?.confidence);expect(many.gaps.join(' ')).toContain('Farklı sitelerde aynı metin');expect(many.bibliography.apa).toHaveLength(3);});
