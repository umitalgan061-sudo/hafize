import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../public/typed/admin-console.ts',import.meta.url),'utf8');
const styles=readFileSync(new URL('../public/account-console.css',import.meta.url),'utf8');

assert.match(source,/const GEO_LAND=\[/);
assert.match(source,/polygon\.map\(projectGeo\)/);
assert.match(source,/class:'geo-land'/);
assert.match(source,/Dünya haritası ve izinle paylaşılan kesin kullanıcı konumları/);
assert.match(styles,/\.geo-land\{[^}]*fill:[^}]*stroke:/s);

console.log('Admin live map OK: local continent silhouettes and accessible map title are present');
