import {it,expect} from 'vitest';
import {calculationFor,conversationCalculation} from './chat-calculation.ts';
it('evaluates complete Turkish questions with precedence',()=>{
 expect(calculationFor('Hesapla: (10,5 + 4,5) × 2')).toContain('≈ 30');
 expect(calculationFor("250 TL’nin %18’i kaçtır?")).toContain('≈ 45');
 expect(calculationFor('12 / 0')).toBeNull();
 expect(calculationFor('Saat 12-15 arası')).toBeNull();
 expect(calculationFor('1.250 + 5')).toBeNull();
});
const ask=(...texts:string[])=>conversationCalculation(texts.flatMap(content=>[{role:'assistant',content:'Önceki yanıt'},{role:'user',content}]));
it('distinguishes the original amount from the result, including consecutive follow-ups',()=>{
 expect(ask("250 TL’nin %18’i kaçtır?", "Peki ya %20’si?")).toBe('250 × 20 / 100 ≈ 50');
 expect(ask("250 TL’nin %18’i kaçtır?", "Sonucun %20’si?")).toBe('45 × 20 / 100 ≈ 9');
 expect(ask("250 TL’nin %18’i kaçtır?", "Peki %20?", "Peki %10?")).toBe('250 × 10 / 100 ≈ 25');
 expect(ask('12+8','Sonucun yüzde 25’i?')).toContain('≈ 5');
});
it('does not guess when the context is absent, ambiguous or changed',()=>{
 expect(ask('Peki ya %20’si?')).toBeNull();
 expect(ask('12+8','Peki ya %20’si?')).toBeNull();
 expect(ask("250 TL’nin %18’i kaçtır?",'Ankara hakkında konuşalım','Peki %10?')).toBeNull();
});
it('computes powers, square roots, remainders and factorials written in Turkish or with symbols',()=>{
 expect(calculationFor('2 üzeri 10 kaçtır')).toBe('2 ^ 10 ≈ 1.024');
 expect(calculationFor('2^10')).toContain('≈ 1.024');
 expect(calculationFor('3 üssü 4 nedir?')).toContain('≈ 81');
 expect(calculationFor('2^3^2')).toContain('≈ 512');
 expect(calculationFor('-2^2')).toContain('≈ -4');
 expect(calculationFor('karekök 144')).toContain('≈ 12');
 expect(calculationFor("144'ün karekökü kaçtır")).toContain('≈ 12');
 expect(calculationFor('√2 × √2')).toContain('≈ 2');
 expect(calculationFor('17 mod 5')).toContain('≈ 2');
 expect(calculationFor("17'nin 5'e bölümünden kalan kaçtır")).toContain('≈ 2');
 expect(calculationFor('5 faktöriyel')).toContain('≈ 120');
 expect(calculationFor('5!')).toContain('≈ 120');
 expect(calculationFor('2 × 3^2 + 1')).toContain('≈ 19');
});
it('refuses roots of negatives, huge results and non-integer remainders or factorials',()=>{
 expect(calculationFor('karekök -4')).toBeNull();
 expect(calculationFor('10 üzeri 20')).toBeNull();
 expect(calculationFor('25 faktöriyel')).toBeNull();
 expect(calculationFor('3,5!')).toBeNull();
 expect(calculationFor('7 mod 0')).toBeNull();
 expect(calculationFor('7,5 mod 2')).toBeNull();
 expect(calculationFor('bugün çok yoruldum!')).toBeNull();
 expect(calculationFor('modern sanat nedir')).toBeNull();
});
import {dateDifferenceFor} from './chat-calculation.ts';
const today=new Date(2026,11,20,15,12);
it('counts days to and since Turkish dates in the user local calendar',()=>{
 expect(dateDifferenceFor("29 Aralık'a kaç gün var",today)).toBe('Bugün 20 Aralık 2026 Pazar; 29 Aralık 2026 Salı tarihine 9 gün var');
 expect(dateDifferenceFor("1 Ocak'a kaç gün kaldı?",today)).toContain('1 Ocak 2027 Cuma tarihine 12 gün var');
 expect(dateDifferenceFor("15 Mart 2026'dan beri kaç gün geçti",today)).toContain('15 Mart 2026 Pazar tarihinden bu yana 280 gün geçti');
 expect(dateDifferenceFor("20 Ekim'den bu yana kaç gün oldu",today)).toContain('61 gün geçti');
 expect(dateDifferenceFor("25.12.2026 tarihine kaç gün var",today)).toContain('5 gün var');
 expect(dateDifferenceFor("1 Ocak 2026 ile 20 Aralık 2026 arası kaç gün",today)).toBe('1 Ocak 2026 Perşembe ile 20 Aralık 2026 Pazar arası 353 gün');
 expect(dateDifferenceFor("20 Aralık'a kaç gün var",today)).toContain('bugün');
});
it('leaves impossible or unrelated dates to the model',()=>{
 expect(dateDifferenceFor("31 Şubat'a kaç gün var",today)).toBeNull();
 expect(dateDifferenceFor('29 Aralık konserine gidiyorum',today)).toBeNull();
 expect(dateDifferenceFor('Bir yıl kaç gündür',today)).toBeNull();
});
it('puts the day count into the chat reference',()=>{
 expect(conversationCalculation([{role:'user',content:"29 Aralık'a kaç gün var"}],today)).toContain('9 gün var');
});
