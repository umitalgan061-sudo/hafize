// @vitest-environment node
// Offline measurement of memory recall without embeddings (the path used when the embedding
// model is unavailable or out of quota). Notes and queries use different Turkish inflections of
// the same words, as people do when they ask about something they said earlier.
import {describe,expect,it} from 'vitest';
import {randomBytes} from 'node:crypto';
import {openHafizeDb} from './hafize-db.ts';
import {createEnvelopeCrypto} from './envelope-crypto.ts';
import {createMemoryBackend} from './memory-backend.ts';

const NOTES:ReadonlyArray<readonly [string,string]>=[
  ['n1','Arabamın lastikleri kışlık olarak değiştirildi.'],
  ['n2','Kızımın okulu Atatürk İlkokulu.'],
  ['n3','Evimizin kirası her ayın beşinde ödeniyor.'],
  ['n4','Annemin doğum günü üç mart.'],
  ['n5','Kitabımı Ayşe’ye ödünç verdim.'],
  ['n6','Diş hekimi randevum perşembe günü saat onda.'],
  ['n7','Köpeğimizin adı Pamuk ve aşıları ekimde yapıldı.'],
  ['n8','Bankadaki hesabın şubesi Kadıköy.'],
  ['n9','Toplantılarda not almayı seviyorum.'],
  ['n10','Bilgisayarımın şifresini değiştirmem gerekiyor.'],
  ['n11','Babamın ilaçları sabah ve akşam alınıyor.'],
  ['n12','Ofisteki yazıcı ikinci katta.'],
  ['n13','Kahvemi şekersiz içerim.'],
  ['n14','Bahçedeki domatesler temmuzda olgunlaştı.'],
  ['n15','Spor salonuna salı ve cuma günleri gidiyorum.'],
  ['n16','Telefonumun ekranı geçen hafta kırıldı.'],
  ['n17','Ağabeyim Ankara’da mühendis.'],
  ['n18','Projenin teslim tarihi ocak sonu.'],
  ['n19','Kediler için mama markası değişti.'],
  ['n20','Uçak biletlerini mail kutumda sakladım.']
];
const QUERIES:ReadonlyArray<readonly [string,string]>=[
  ['arabanın lastiği ne oldu','n1'],
  ['kızım hangi okula gidiyor','n2'],
  ['ev kirası ne zaman','n3'],
  ['annem ne zaman doğdu, doğum gününü söyle','n4'],
  ['kitap kimde','n5'],
  ['dişçi randevusu','n6'],
  ['köpeğin aşısı','n7'],
  ['banka şubem neresi','n8'],
  ['toplantıda ne yapmayı severim','n9'],
  ['bilgisayar şifresi','n10'],
  ['babam ilacını ne zaman alıyor','n11'],
  ['yazıcıyı nerede bulurum','n12'],
  ['kahve nasıl içiyorum','n13'],
  ['domates ne zaman olgunlaştı','n14'],
  ['spora hangi günler gidiyorum','n15'],
  ['telefon ekranım','n16'],
  ['ağabeyimin mesleği','n17'],
  ['proje teslimi','n18'],
  ['kedi maması','n19'],
  ['uçak bileti nerede','n20']
];

// Written after the endings list was settled and never used to tune it.
const HELD_NOTES:ReadonlyArray<readonly [string,string]>=[
  ['h1','Komşumuzun çocuğu piyano dersi alıyor.'],
  ['h2','Arkadaşımın düğünü haziranda İzmir’de.'],
  ['h3','Faturalarımı otomatik ödemeye bağladım.'],
  ['h4','Ayakkabılarım tamirde, cumartesi alınacak.'],
  ['h5','Dedemin köyü Kastamonu’da.'],
  ['h6','Hocamın e-posta adresi okul sitesinde yazıyor.'],
  ['h7','Çiçeklerimi haftada iki kez suluyorum.'],
  ['h8','Gözlüğümün camı çizildi.'],
  ['h9','Kuzenimle her yaz tatile gideriz.'],
  ['h10','Mutfaktaki musluk damlatıyor.'],
  ['h11','Doktorum kolesterol için yürüyüş önerdi.'],
  ['h12','Patronum cuma toplantısını iptal etti.'],
  ['h13','Bisikletimin zinciri paslandı.'],
  ['h14','Yeğenimin karnesi çok iyi geldi.'],
  ['h15','Bulaşık makinesinin garantisi bitti.']];
const HELD_QUERIES:ReadonlyArray<readonly [string,string]>=[
  ['komşunun çocuğu ne dersi alıyor','h1'],
  ['arkadaşımın düğün tarihi','h2'],
  ['faturalar nasıl ödeniyor','h3'],
  ['ayakkabı tamiri','h4'],
  ['dedem nereli','h5'],
  ['hocanın mail adresi','h6'],
  ['çiçekleri ne sıklıkla sularım','h7'],
  ['gözlük camı','h8'],
  ['kuzenim ile tatil','h9'],
  ['mutfak musluğu','h10'],
  ['doktor ne önerdi','h11'],
  ['patron toplantıyı iptal etti mi','h12'],
  ['bisiklet zinciri','h13'],
  ['yeğenin karnesi','h14'],
  ['bulaşık makinesi garantisi','h15']];

async function measure(notes:ReadonlyArray<readonly [string,string]>,queries:ReadonlyArray<readonly [string,string]>,k:number){
  const db=openHafizeDb(':memory:');const crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});
  const memory=createMemoryBackend({db,crypto});
  const ids=new Map<string,string>();
  for(const [key,text] of notes){const record=await memory.put({ownerId:'alice',content:text,kind:'semantic'});ids.set(record.id,key);}
  let hits=0,first=0;const misses:string[]=[];
  for(const [query,want] of queries){const found=(await memory.query({ownerId:'alice',query,topK:k})).map(row=>ids.get(row.id));if(found.includes(want))hits++;else misses.push(query+' → '+found.join(','));if(found[0]===want)first++;}
  db.close();
  return {recall:hits/queries.length,top1:first/queries.length,misses};
}
describe('Turkish memory recall without embeddings',()=>{
  // Before Turkish roots were indexed: 13 of 20 here and 14 of 15 on the held-out set.
  it('finds the note behind differently inflected words',async()=>{
    const {recall,top1,misses}=await measure(NOTES,QUERIES,3);
    expect(recall,misses.join(' | ')).toBeGreaterThanOrEqual(0.95);
    expect(top1).toBeGreaterThanOrEqual(0.85);
  });
  it('holds up on notes it was not tuned on',async()=>{
    const {recall,top1,misses}=await measure(HELD_NOTES,HELD_QUERIES,3);
    expect(recall,misses.join(' | ')).toBeGreaterThanOrEqual(14/15);
    expect(top1).toBeGreaterThanOrEqual(14/15);
  });
  it('keeps owners apart and finds nothing for unrelated words',async()=>{
    const db=openHafizeDb(':memory:');const crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)});
    const memory=createMemoryBackend({db,crypto});
    await memory.put({ownerId:'alice',content:'Arabamın lastikleri değişti.',kind:'semantic'});
    expect(await memory.query({ownerId:'bob',query:'arabanın lastiği',topK:3})).toEqual([]);
    expect(await memory.query({ownerId:'alice',query:'piyano dersi',topK:3})).toEqual([]);
    db.close();
  });
});

describe('turkishStem',()=>{
  it('brings inflected forms of one word to one root and hardens the last consonant',async()=>{
    const {turkishStem}=await import('./memory-backend.ts');
    expect(turkishStem('arabamin')).toBe(turkishStem('arabanin'));
    expect(turkishStem('kitabimi')).toBe('kitap');
    expect(turkishStem('kopegimizin')).toBe(turkishStem('kopegin'));
    // Short words are left alone.
    expect(turkishStem('ev')).toBe('ev');
  });
});
