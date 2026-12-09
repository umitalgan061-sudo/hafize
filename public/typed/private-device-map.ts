import {isDisplayableSharedPoint,isFreshSharedPoint} from './admin-map-selection.ts';
type Point={lat:number;lng:number;loc_at:number;loc_src:string;loc_acc?:number;loc_persistent?:boolean};
const NS='http://www.w3.org/2000/svg';
const wrap=(v:number)=>((v+180)%360+360)%360-180;
export function privatePointProjection(point:{lat:number;lng:number},lat:number,lng:number){
 const cosine=Math.max(.01,Math.cos(point.lat*Math.PI/180));
 return {x:180+wrap(lng-point.lng)*cosine*36,y:110-(lat-point.lat)*36};
}
function svg(tag:string,attributes:Record<string,string|number>){
 const node=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attributes))node.setAttribute(k,String(v));return node;
}
let assets:Promise<any[]>|undefined;
/** Local public geographic context only. No private coordinate is sent to
 * any tile provider, URL, telemetry, cache or third-party map API. */
export function renderPrivatePoint(host:HTMLElement,point:Point){
 host.replaceChildren();
 if(!isDisplayableSharedPoint(point))return;
 const figure=document.createElement('figure');figure.className='private-device-map';
 const caption=document.createElement('figcaption');caption.textContent=(isFreshSharedPoint(point)?'Güncel konum · ':'Son bilinen konum (güncel değil) · ')+new Date(point.loc_at).toLocaleString('tr-TR')+' · '+point.lat.toFixed(6)+', '+point.lng.toFixed(6)+' · '+(Number.isFinite(point.loc_acc)&&point.loc_acc!>0?'± '+Math.round(point.loc_acc!)+' m':'Doğruluk bilinmiyor')+' · Yerel bölge haritası (sokak haritası değildir).';
 const map=svg('svg',{viewBox:'0 0 360 220',role:'img','aria-label':'Paylaşılan konumun yerel bölge haritası'});
 const base=svg('g',{}),overlay=svg('g',{});
 map.append(svg('rect',{width:360,height:220,fill:'#dceaf4'}),base,overlay);
 const meters=Number(point.loc_acc);
 if(Number.isFinite(meters)&&meters>0)overlay.append(svg('circle',{cx:180,cy:110,r:Math.min(180,meters/111320*36),fill:'#2563eb22',stroke:'#2563eb','stroke-width':1}));
 overlay.append(svg('circle',{cx:180,cy:110,r:6,fill:'#2563eb',stroke:'white','stroke-width':2}));
 figure.append(map,caption);host.append(figure);
 const valid=()=>figure.isConnected&&host.contains(figure)&&isDisplayableSharedPoint(point);
 if(!assets)assets=Promise.all(['/world-countries-110m.geojson','/map-places-50m.json'].map(async url=>{const r=await fetch(url,{credentials:'same-origin'});if(!r.ok)throw Error('map unavailable');return r.json();})).catch(e=>{assets=undefined;throw e;});
 void assets.then(([world,cities])=>{
  if(!valid())return;
  for(const feature of world.features??[]){
   const g=feature.geometry;const polys=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
   for(const poly of polys){
    let path='';
    for(const ring of poly){
     if(!Array.isArray(ring)||ring.length<3)continue;
     // Do not draw a wrapped polygon across the opposite edge.
     const xs=ring.map(([lng,lat])=>privatePointProjection(point,lat,lng));
     if(xs.some((p,i)=>i>0&&Math.abs(p.x-xs[i-1].x)>3000))continue;
     path+=xs.map((p,i)=>(i?'L':'M')+p.x.toFixed(1)+' '+p.y.toFixed(1)).join(' ')+'Z';
    }
    if(path)base.append(svg('path',{d:path,fill:'#f7f4e8',stroke:'#a4b4aa','stroke-width':.65,'fill-rule':'evenodd'}));
   }
  }
  const nearby=(Array.isArray(cities)?cities:[]).map(c=>({...c,...privatePointProjection(point,c.lat,c.lon)})).filter(c=>c.x>12&&c.x<320&&c.y>12&&c.y<210&&Math.hypot(c.x-180,c.y-110)>13).sort((a,b)=>Math.hypot(a.x-180,a.y-110)-Math.hypot(b.x-180,b.y-110)).slice(0,8);
  for(const c of nearby){base.append(svg('circle',{cx:c.x,cy:c.y,r:2,fill:'#52636b'}));const label=svg('text',{x:c.x+4,y:c.y-4,fill:'#35434a','font-size':9});label.textContent=String(c.name);base.append(label);}
 }).catch(()=>{if(valid())caption.textContent+=' Yerel harita verisi yüklenemedi; koordinat bilgisi geçerli.';});
}
