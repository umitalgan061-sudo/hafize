import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';

const SOURCE='https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_admin_0_countries.geojson';
const EXPECTED_SHA256='6866c877d39cba9c357620878839b336d569f8c662d3cfab4cb1dbe2d39c977f';
const TARGET=new URL('../public/world-countries-110m.geojson',import.meta.url);

const response=await fetch(SOURCE,{signal:AbortSignal.timeout(30_000)});
if(!response.ok)throw new Error('Natural Earth verisi indirilemedi: HTTP '+response.status);
const source=await response.text();
const digest=createHash('sha256').update(source).digest('hex');
if(digest!==EXPECTED_SHA256)throw new Error('Natural Earth veri ozeti beklenen surumle eslesmiyor: '+digest);

const raw=JSON.parse(source);
const roundCoordinates=value=>Array.isArray(value)
  ? value.map(roundCoordinates)
  : typeof value==='number' ? Math.round(value*100)/100 : value;
const features=(raw.features||[]).filter(feature=>['Polygon','MultiPolygon'].includes(feature?.geometry?.type)).map(feature=>({
  type:'Feature',
  properties:{
    name:String(feature.properties?.ADMIN||feature.properties?.NAME||''),
    iso2:String(feature.properties?.ISO_A2_EH||feature.properties?.ISO_A2||feature.properties?.POSTAL||'').toUpperCase()
  },
  geometry:{type:feature.geometry.type,coordinates:roundCoordinates(feature.geometry.coordinates)}
}));
if(features.length<170)throw new Error('Natural Earth ulke sayisi beklenenden az: '+features.length);
await writeFile(TARGET,JSON.stringify({type:'FeatureCollection',source:'Natural Earth 5.1.2 · public domain',features})+'\n','utf8');
console.log('Dunya haritasi verisi guncellendi: '+features.length+' ulke, '+TARGET.pathname);
