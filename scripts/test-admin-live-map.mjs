import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../public/typed/admin-console.ts',import.meta.url),'utf8');
const styles=readFileSync(new URL('../public/account-console.css',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/admin.html',import.meta.url),'utf8');
const world=JSON.parse(readFileSync(new URL('../public/world-countries-110m.geojson',import.meta.url),'utf8'));

assert.match(source,/const GEO_LAND=\[/);
assert.match(source,/polygon\.map\(projectGeo\)/);
assert.match(source,/class:'geo-land'/);
assert.match(source,/Dünya haritası ve izinle paylaşılan kesin kullanıcı konumları/);
assert.match(styles,/\.geo-land\{[^}]*fill:[^}]*stroke:/s);
assert.match(source,/GEO_DATA_URL='\/world-countries-110m\.geojson'/);
assert.match(source,/data\.features\.length<170/);
assert.match(source,/class:'geo-country-shape'/);
assert.match(source,/installGeoNavigation\(host,svg,status\)/);
assert.match(source,/host\.dataset\.mapReady='detailed'/);
assert.match(styles,/\.geo-country-shape\{[^}]*fill:[^}]*stroke:/s);
assert.match(styles,/\.geo-map-controls/);
assert.match(styles,/\.geo-ocean/);
assert.match(html,/id="geo-map"[^>]*role="region"/);
assert.equal(world.type,'FeatureCollection');
assert.equal(world.features.length,177);
assert.equal(world.source,'Natural Earth 5.1.2 · public domain');
assert(world.features.every(feature=>['Polygon','MultiPolygon'].includes(feature.geometry?.type)));
assert(world.features.some(feature=>feature.properties?.iso2==='TR'&&/Turkey|Türkiye/i.test(feature.properties?.name||'')));
assert(world.features.reduce((sum,feature)=>sum+JSON.stringify(feature.geometry.coordinates).length,0)>100_000);

console.log('Admin live map OK: local continent silhouettes and accessible map title are present');
console.log('Admin live map detailed layer OK: 177 local country boundaries, zoom controls, active-country styling and offline fallback are present');
