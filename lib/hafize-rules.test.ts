import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';

// Finding 13: the rules file was cleaned up. These lines guard the safety, permission and test
// rules so a later edit (by a person or by Hafize's own agent) cannot quietly drop them.
const rules=readFileSync(new URL('../HAFIZE_RULES.md',import.meta.url),'utf8');
const REQUIRED=[
 'Self-development değişikliklerini doğrudan `main` üzerine merge etme.',
 'Test başarısızsa bunu saklama',
 'hiçbir zaman `public/`, istemci JavaScript\'i, HTML, manifest veya repoya commit edilmez',
 'Dış servislerde yazma/silme işlemleri için açık kullanıcı yetkisi gerekir.',
 'Ajanın kendi yetkisini yükseltmesine izin verilmez.',
 'Self-development ajanı `.github/workflows/` üzerinde otomatik değişiklik yapmaz.',
 'Repo silme, secret görüntüleme veya korumaları devre dışı bırakma ajan aracı olarak sunulmaz.',
 'Oturum, yetkilendirme ve üye erişim denetimleri hiçbir değişiklikle zayıflatılamaz',
 'Kullanıcı verisi silinmez',
 'Ücretli servis veya plan oluşturulmaz',
 'Testi geçmek için test silinmez, atlanmaz veya karantinaya alınmaz.',
 'insan onayı gerektirir',
 'yapay satır doldurma gerekçesi değildir',
 'değişiklik hacmi hedefinden daha yüksek önceliklidir',
];
describe('HAFIZE_RULES.md',()=>{
 it('keeps every safety, permission and test rule',()=>{
  expect(REQUIRED.filter(line=>!rules.includes(line))).toEqual([]);
 });
 it('no longer sets a changed-line target or limit for a round',()=>{
  expect(rules).not.toMatch(/\b[34]000\s*(\+|değişen satır)/);
 });
});
