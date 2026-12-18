import {describe,it,expect} from 'vitest';
import {randomBytes} from 'node:crypto';
import {buildGeoJson,buildKml,parseGeo} from './geo-artifacts.ts';
import {explicitArtifactRequest} from './artifact-intent.ts';
import {createArtifactStore} from './artifact-store.ts';
import {createEnvelopeCrypto} from './envelope-crypto.ts';
import {openHafizeDb} from './hafize-db.ts';

const text=(b:Uint8Array)=>new TextDecoder().decode(b);
const geo=(value:unknown)=>JSON.stringify(value);
const signedArea=(ring:number[][])=>{let s=0;for(let i=1;i<ring.length;i++)s+=ring[i-1]![0]!*ring[i]![1]!-ring[i]![0]!*ring[i-1]![1]!;return s;};

describe('GeoJSON and KML files',()=>{
 it('writes TUREF TM30 input as WGS 84 longitude/latitude in a valid FeatureCollection',()=>{
  // 744455.953, 4426051.868 in EPSG:5254 is 32.8597 E, 39.9334 N (pyproj).
  const out=JSON.parse(text(buildGeoJson(geo({crs:'EPSG:5254',features:[{type:'Point',coordinates:[744455.953,4426051.868],name:'Kızılay',properties:{ada:'123',parsel:4,kontrol:true,not:null}}]}))));
  expect(out.type).toBe('FeatureCollection');
  expect(out.crs).toBeUndefined();
  const [f]=out.features;
  expect(f).toMatchObject({type:'Feature',geometry:{type:'Point'},properties:{name:'Kızılay',ada:'123',parsel:4,kontrol:true,not:null}});
  expect(Math.abs(f.geometry.coordinates[0]-32.8597)).toBeLessThan(1e-7);
  expect(Math.abs(f.geometry.coordinates[1]-39.9334)).toBeLessThan(1e-7);
 });

 it('closes rings and applies the right-hand rule to outer rings and holes',()=>{
  const clockwise=[[32.80,39.96],[32.88,39.96],[32.88,39.90],[32.80,39.90]];
  const hole=[[32.82,39.92],[32.84,39.92],[32.84,39.94],[32.82,39.94]];
  const [f]=JSON.parse(text(buildGeoJson(geo({features:[{type:'Polygon',coordinates:[clockwise,hole]}]})))).features;
  const [outer,inner]=f.geometry.coordinates as number[][][];
  expect(outer).toHaveLength(5);expect(outer![0]).toEqual(outer![4]);
  expect(signedArea(outer!)).toBeGreaterThan(0);
  expect(signedArea(inner!)).toBeLessThan(0);
 });

 it('writes KML 2.2 with escaped names and data, lines and polygon holes',()=>{
  const kml=text(buildKml(geo({features:[
   {type:'Point',coordinates:[32.85,39.93],name:'A & B <ofis>',properties:{'tür':'"bina"'}},
   {type:'LineString',coordinates:[[32.85,39.93],[32.86,39.94]]},
   {type:'Polygon',coordinates:[[[32.8,39.9],[32.9,39.9],[32.9,40],[32.8,40]],[[32.82,39.92],[32.84,39.92],[32.84,39.94]]]}
  ]}),'Saha & Plan'));
  expect(kml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">')).toBe(true);
  expect(kml).toContain('<name>Saha &amp; Plan</name>');
  expect(kml).toContain('<name>A &amp; B &lt;ofis&gt;</name>');
  expect(kml).toContain('<Data name="tür"><value>&quot;bina&quot;</value></Data>');
  expect(kml).toContain('<Point><coordinates>32.85,39.93</coordinates></Point>');
  expect(kml).toContain('<LineString><tessellate>1</tessellate><coordinates>32.85,39.93 32.86,39.94</coordinates>');
  expect(kml.match(/<innerBoundaryIs>/g)).toHaveLength(1);
  expect(kml).not.toMatch(/<script|href|<a /i);
 });

 it('refuses ED50, unknown keys, bad geometry and oversized input',()=>{
  const reject=(value:unknown,code='ARTIFACT_GEO_INVALID')=>expect(()=>parseGeo(typeof value==='string'?value:geo(value))).toThrow(code);
  reject({crs:'EPSG:2320',features:[{type:'Point',coordinates:[500000,4400000]}]},'ARTIFACT_GEO_DATUM_UNSUPPORTED');
  reject({crs:'EPSG:2154',features:[{type:'Point',coordinates:[1,2]}]});
  reject({features:[{type:'Point',coordinates:[32,39],style:'x'}]});
  reject({features:[{type:'Point',coordinates:[200,39]}]});
  reject({features:[{type:'LineString',coordinates:[[32,39]]}]});
  reject({features:[{type:'Polygon',coordinates:[[[32,39],[33,39],[34,39]]]}]});
  reject({features:[{type:'MultiPoint',coordinates:[[32,39]]}]});
  reject({features:[{type:'Point',coordinates:[32,39],properties:{a:{nested:1}}}]});
  reject({features:[]});
  reject({features:[{type:'LineString',coordinates:Array.from({length:5001},(_,i)=>[30+i/10000,39])}]});
  reject('not json');
 });

 it('opens the tool for explicit GeoJSON or KML requests and stores both formats',()=>{
  expect(explicitArtifactRequest('Bu noktaları GeoJSON olarak hazırla')).toBe('geojson');
  expect(explicitArtifactRequest('Parselleri KML dosyası olarak oluştur')).toBe('kml');
  expect(explicitArtifactRequest('Google Earth için dosya hazırla')).toBe('kml');
  expect(explicitArtifactRequest('GeoJSON nedir?')).toBeNull();
  expect(explicitArtifactRequest('KML ile GeoJSON hazırla')).toBeNull();
  const db=openHafizeDb(':memory:'),crypto=createEnvelopeCrypto({db,masterKey:randomBytes(32)}),store=createArtifactStore(db);
  try{
   const json=geo({features:[{type:'Point',coordinates:[32.85,39.93],name:'Ofis'}]});
   const a=store.create('u',{name:'Noktalar.geojson',workbookJson:json},crypto.forOwner('u'),undefined,'geojson');
   expect(a).toMatchObject({name:'Noktalar.geojson',mime:'application/geo+json; charset=utf-8',verified:true});
   const b=store.create('u',{name:'Noktalar',workbookJson:json},crypto.forOwner('u'),undefined,'kml');
   expect(b.name).toBe('Noktalar.kml');
   expect(text(store.read(b.id,'u',crypto.forOwner('u'))!.bytes)).toContain('<name>Noktalar</name>');
   expect(()=>store.create('u',{name:'x',workbookJson:geo({crs:'EPSG:23036',features:[{type:'Point',coordinates:[1,2]}]})},crypto.forOwner('u'),undefined,'kml')).toThrow('ARTIFACT_GEO_DATUM_UNSUPPORTED');
  }finally{db.close();}
 });
});
