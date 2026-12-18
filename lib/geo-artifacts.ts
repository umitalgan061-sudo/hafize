// GeoJSON and KML files built from points, lines and polygons the model passes in. Coordinates may be given in
// any system geo_compute supports (TUREF TM zones, UTM, Web Mercator); both formats are written in WGS 84
// longitude/latitude as their specifications require (RFC 7946, OGC KML 2.2). The file is only handed to the
// owner to open in a GIS application; nothing is sent to a map service.
import {crsFor,GeoComputeError,toLonLat} from './geo-compute.ts';
export type GeoFormat='geojson'|'kml';
export const GEO_MIME:Readonly<Record<GeoFormat,string>>=Object.freeze({geojson:'application/geo+json; charset=utf-8',kml:'application/vnd.google-earth.kml+xml; charset=utf-8'});
export const GEO_LIMITS=Object.freeze({features:500,vertices:5000,properties:20,text:500});
type Position=[number,number];
type Geometry={type:'Point';coordinates:Position}|{type:'LineString';coordinates:Position[]}|{type:'Polygon';coordinates:Position[][]};
type Feature={name?:string;properties:Record<string,string|number|boolean|null>;geometry:Geometry};
const encoder=new TextEncoder();
function invalid():never{throw Error('ARTIFACT_GEO_INVALID');}
const clean=(text:string)=>Array.from(text).filter(c=>{const n=c.codePointAt(0)!;return n===9||n===10||n===13||n>=32&&n!==127;}).join('');
const round=(v:number)=>Number(v.toFixed(7));

export function parseGeo(json:unknown):Feature[]{
 if(typeof json!=='string'||!json.length||json.length>12000)invalid();
 let data:unknown;try{data=JSON.parse(json);}catch{invalid();}
 if(!data||typeof data!=='object'||Array.isArray(data))invalid();
 const root=data as Record<string,unknown>;
 if(Object.keys(root).some(k=>k!=='crs'&&k!=='features')||!Array.isArray(root.features)||!root.features.length||root.features.length>GEO_LIMITS.features)invalid();
 let crs;
 try{crs=crsFor(root.crs??4326);}catch(error){if(error instanceof GeoComputeError&&error.code==='GEO_DATUM_UNSUPPORTED')throw Error('ARTIFACT_GEO_DATUM_UNSUPPORTED');invalid();}
 let vertices=0;
 const position=(value:unknown):Position=>{
  if(!Array.isArray(value)||value.length!==2||!value.every(v=>typeof v==='number'&&Number.isFinite(v)))invalid();
  if(++vertices>GEO_LIMITS.vertices)invalid();
  let p:Position;try{p=toLonLat(crs,value[0] as number,value[1] as number);}catch{invalid();}
  return [round(p[0]),round(p[1])];
 };
 const line=(value:unknown,min:number):Position[]=>{if(!Array.isArray(value)||value.length<min)invalid();return value.map(position);};
 return root.features.map((raw:unknown):Feature=>{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))invalid();
  const f=raw as Record<string,unknown>;
  if(Object.keys(f).some(k=>!['type','coordinates','name','properties'].includes(k)))invalid();
  let geometry:Geometry;
  if(f.type==='Point')geometry={type:'Point',coordinates:position(f.coordinates)};
  else if(f.type==='LineString')geometry={type:'LineString',coordinates:line(f.coordinates,2)};
  else if(f.type==='Polygon'){
   if(!Array.isArray(f.coordinates)||!f.coordinates.length||f.coordinates.length>50)invalid();
   const rings=f.coordinates.map((ring:unknown,index:number)=>{
    const pts=line(ring,3);
    const first=pts[0]!,last=pts[pts.length-1]!;
    if(first[0]!==last[0]||first[1]!==last[1])pts.push([first[0],first[1]]);
    if(pts.length<4)invalid();
    // Right-hand rule (RFC 7946 §3.1.6): the outer ring runs counter-clockwise, holes clockwise.
    let twice=0;for(let i=1;i<pts.length;i++)twice+=(pts[i-1]![0]*pts[i]![1]-pts[i]![0]*pts[i-1]![1]);
    if(twice===0)invalid();
    return (index===0)===(twice>0)?pts:pts.reverse();
   });
   geometry={type:'Polygon',coordinates:rings};
  }else return invalid();
  const props:Record<string,string|number|boolean|null>={};
  if(f.properties!==undefined){
   if(!f.properties||typeof f.properties!=='object'||Array.isArray(f.properties))invalid();
   const entries=Object.entries(f.properties as Record<string,unknown>);
   if(entries.length>GEO_LIMITS.properties)invalid();
   for(const [key,value] of entries){
    if(!key||key.length>64||/[\u0000-\u001f]/.test(key))invalid();
    if(value===null||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))props[key]=value as null|boolean|number;
    else if(typeof value==='string'&&value.length<=GEO_LIMITS.text)props[key]=clean(value);
    else invalid();
   }
  }
  if(f.name!==undefined&&(typeof f.name!=='string'||!f.name.trim()||f.name.length>200))invalid();
  return {...(typeof f.name==='string'?{name:clean(f.name).trim()}:{}),properties:props,geometry};
 });
}

export function buildGeoJson(json:unknown):Uint8Array{
 const features=parseGeo(json).map(f=>({type:'Feature',properties:{...(f.name?{name:f.name}:{}),...f.properties},geometry:f.geometry}));
 return encoder.encode(JSON.stringify({type:'FeatureCollection',features},null,1)+'\n');
}

const xml=(text:string)=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const coords=(list:Position[])=>list.map(p=>p[0]+','+p[1]).join(' ');
export function buildKml(json:unknown,documentName='Hafize'):Uint8Array{
 const placemarks=parseGeo(json).map(f=>{
  const g=f.geometry;
  const geometry=g.type==='Point'?`<Point><coordinates>${g.coordinates[0]},${g.coordinates[1]}</coordinates></Point>`
   :g.type==='LineString'?`<LineString><tessellate>1</tessellate><coordinates>${coords(g.coordinates)}</coordinates></LineString>`
   :`<Polygon><outerBoundaryIs><LinearRing><coordinates>${coords(g.coordinates[0]!)}</coordinates></LinearRing></outerBoundaryIs>${g.coordinates.slice(1).map(r=>`<innerBoundaryIs><LinearRing><coordinates>${coords(r)}</coordinates></LinearRing></innerBoundaryIs>`).join('')}</Polygon>`;
  const data=Object.entries(f.properties);
  return `<Placemark>${f.name?`<name>${xml(f.name)}</name>`:''}${data.length?`<ExtendedData>${data.map(([k,v])=>`<Data name="${xml(k)}"><value>${xml(v===null?'':String(v))}</value></Data>`).join('')}</ExtendedData>`:''}${geometry}</Placemark>`;
 });
 return encoder.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(clean(documentName).slice(0,120))}</name>${placemarks.join('\n')}</Document></kml>\n`);
}
