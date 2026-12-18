// Coordinate conversion, geodesic distance and polygon area, computed on this server with no network call.
// Transverse Mercator uses Krüger's series to sixth order (Karney 2011), accurate to well under a millimetre
// within the zones used here. Supported systems: WGS 84 (EPSG:4326), Web Mercator (EPSG:3857), UTM zones
// (EPSG:326xx north, 327xx south) and the Turkish TUREF / ITRF96 3-degree TM zones (EPSG:5253–5259).
// ED50-based systems need a datum shift with local parameters, so they are refused rather than guessed.
export class GeoComputeError extends Error {
 readonly code:string;
 constructor(code:string,message:string){super(message);this.code=code;}
}
const A_WGS84=6378137,F_WGS84=1/298.257223563,F_GRS80=1/298.257222101;
type Projection={kind:'geographic'}|{kind:'webmercator'}|{kind:'tm';lon0:number;k0:number;fe:number;fn:number;f:number};
type Crs={code:number;name:string;projection:Projection};
const TUREF_ZONES:Readonly<Record<number,number>>={5253:27,5254:30,5255:33,5256:36,5257:39,5258:42,5259:45};
const ED50_TM=new Set([2319,2320,2321,2322,2323,2324,2325,23035,23036,23037,23038]);
function fail(code:string,message:string):never{throw new GeoComputeError(code,message);}
export function crsFor(input:unknown):Crs{
 const raw=typeof input==='number'?String(input):typeof input==='string'?input.trim().toUpperCase().replace(/^EPSG:/,''):'';
 if(!/^\d{4,5}$/.test(raw))fail('GEO_CRS_INVALID','Koordinat sistemi EPSG kodu olarak verilmeli (örn. EPSG:4326, EPSG:5254).');
 const code=Number(raw);
 if(code===4326)return {code,name:'WGS 84 (enlem/boylam)',projection:{kind:'geographic'}};
 if(code===3857)return {code,name:'WGS 84 / Web Mercator',projection:{kind:'webmercator'}};
 if(code>=32601&&code<=32660||code>=32701&&code<=32760){
  const zone=code%100,south=code>32700;
  return {code,name:'WGS 84 / UTM '+zone+(south?'S':'N'),projection:{kind:'tm',lon0:zone*6-183,k0:0.9996,fe:500000,fn:south?10000000:0,f:F_WGS84}};
 }
 if(TUREF_ZONES[code]!==undefined)return {code,name:'TUREF / TM'+TUREF_ZONES[code],projection:{kind:'tm',lon0:TUREF_ZONES[code]!,k0:1,fe:500000,fn:0,f:F_GRS80}};
 if(ED50_TM.has(code))fail('GEO_DATUM_UNSUPPORTED','EPSG:'+code+' ED50 datumunda; ED50 ile WGS 84/TUREF arasındaki dönüşüm bölgesel parametre ister ve burada tahmin edilmez. Kurumun onaylı dönüşüm parametreleriyle bir CBS yazılımında dönüştürün.');
 return fail('GEO_CRS_UNSUPPORTED','EPSG:'+code+' desteklenmiyor. Desteklenen: 4326, 3857, UTM (326xx/327xx), TUREF TM27–TM45 (5253–5259).');
}
// Krüger series coefficients for one flattening, cached.
const series=new Map<number,{A:number;alpha:number[];beta:number[];e:number}>();
function krueger(f:number,a=A_WGS84){
 const cached=series.get(f);if(cached)return cached;
 const n=f/(2-f),n2=n*n,n3=n2*n,n4=n3*n,n5=n4*n,n6=n5*n;
 const A=a/(1+n)*(1+n2/4+n4/64+n6/256);
 const alpha=[
  n/2-2/3*n2+5/16*n3+41/180*n4-127/288*n5+7891/37800*n6,
  13/48*n2-3/5*n3+557/1440*n4+281/630*n5-1983433/1935360*n6,
  61/240*n3-103/140*n4+15061/26880*n5+167603/181440*n6,
  49561/161280*n4-179/168*n5+6601661/7257600*n6,
  34729/80640*n5-3418889/1995840*n6,
  212378941/319334400*n6];
 const beta=[
  n/2-2/3*n2+37/96*n3-1/360*n4-81/512*n5+96199/604800*n6,
  1/48*n2+1/15*n3-437/1440*n4+46/105*n5-1118711/3870720*n6,
  17/480*n3-37/840*n4-209/4480*n5+5569/90720*n6,
  4397/161280*n4-11/504*n5-830251/7257600*n6,
  4583/161280*n5-108847/3991680*n6,
  20648693/638668800*n6];
 const value={A,alpha,beta,e:Math.sqrt(f*(2-f))};series.set(f,value);return value;
}
const rad=Math.PI/180;
function tmForward(p:Extract<Projection,{kind:'tm'}>,lon:number,lat:number):[number,number]{
 const {A,alpha,e}=krueger(p.f);
 let dLon=(lon-p.lon0)*rad;dLon=Math.atan2(Math.sin(dLon),Math.cos(dLon));
 if(Math.abs(dLon)>Math.PI/2*0.99)fail('GEO_OUT_OF_ZONE','Nokta bu dilimin merkez meridyeninden çok uzakta.');
 const phi=lat*rad,s=Math.sin(phi);
 const t=Math.sinh(Math.atanh(s)-e*Math.atanh(e*s));
 const xi1=Math.atan2(t,Math.cos(dLon)),eta1=Math.asinh(Math.sin(dLon)/Math.hypot(t,Math.cos(dLon)));
 let xi=xi1,eta=eta1;
 alpha.forEach((a,j)=>{const k=2*(j+1);xi+=a*Math.sin(k*xi1)*Math.cosh(k*eta1);eta+=a*Math.cos(k*xi1)*Math.sinh(k*eta1);});
 return [p.fe+p.k0*A*eta,p.fn+p.k0*A*xi];
}
function tmInverse(p:Extract<Projection,{kind:'tm'}>,x:number,y:number):[number,number]{
 const {A,beta,e}=krueger(p.f);
 const xi=(y-p.fn)/(p.k0*A),eta=(x-p.fe)/(p.k0*A);
 let xi1=xi,eta1=eta;
 beta.forEach((b,j)=>{const k=2*(j+1);xi1-=b*Math.sin(k*xi)*Math.cosh(k*eta);eta1-=b*Math.cos(k*xi)*Math.sinh(k*eta);});
 const tau1=Math.sin(xi1)/Math.hypot(Math.sinh(eta1),Math.cos(xi1));
 const lam=Math.atan2(Math.sinh(eta1),Math.cos(xi1));
 const e2=e*e;let tau=tau1;
 for(let i=0;i<8;i++){
  const sigma=Math.sinh(e*Math.atanh(e*tau/Math.hypot(1,tau)));
  const taui=tau*Math.hypot(1,sigma)-sigma*Math.hypot(1,tau);
  const d=(tau1-taui)/Math.hypot(1,taui)*(1+(1-e2)*tau*tau)/((1-e2)*Math.hypot(1,tau));
  tau+=d;if(Math.abs(d)<1e-14)break;
 }
 return [p.lon0+lam/rad,Math.atan(tau)/rad];
}
function toGeographic(crs:Crs,x:number,y:number):[number,number]{
 const p=crs.projection;
 if(p.kind==='geographic')return [x,y];
 if(p.kind==='webmercator')return [x/A_WGS84/rad,(2*Math.atan(Math.exp(y/A_WGS84))-Math.PI/2)/rad];
 return tmInverse(p,x,y);
}
function fromGeographic(crs:Crs,lon:number,lat:number):[number,number]{
 const p=crs.projection;
 if(p.kind==='geographic')return [lon,lat];
 if(p.kind==='webmercator'){if(Math.abs(lat)>85.06)fail('GEO_OUT_OF_RANGE','Web Mercator ±85,06° enlem dışını gösteremez.');return [A_WGS84*lon*rad,A_WGS84*Math.log(Math.tan(Math.PI/4+lat*rad/2))];}
 return tmForward(p,lon,lat);
}
function points(value:unknown,max:number,min=1):[number,number][]{
 if(!Array.isArray(value)||value.length<min||value.length>max)fail('GEO_POINTS_INVALID','Nokta listesi '+min+' ile '+max+' arasında [x, y] çifti olmalı.');
 return value.map(p=>{if(!Array.isArray(p)||p.length!==2||!p.every(v=>typeof v==='number'&&Number.isFinite(v)))fail('GEO_POINTS_INVALID','Her nokta [x, y] sayı çifti olmalı.');return [p[0],p[1]] as [number,number];});
}
function checkLonLat([lon,lat]:[number,number]){if(Math.abs(lat)>90||Math.abs(lon)>180)fail('GEO_OUT_OF_RANGE','Boylam ±180, enlem ±90 içinde olmalı; EPSG:4326 noktaları [boylam, enlem] sırasıyla verilir.');}
/** Vincenty's inverse on WGS 84; refuses the near-antipodal case where it does not converge. */
/** Converts one point of a supported system to [longitude, latitude] on WGS 84, refusing out-of-range input. */
export function toLonLat(crs:ReturnType<typeof crsFor>,x:number,y:number):[number,number]{
 if(!Number.isFinite(x)||!Number.isFinite(y))fail('GEO_POINTS_INVALID','Koordinatlar sonlu sayı olmalı.');
 const g=toGeographic(crs,x,y);checkLonLat(g);return g;
}
export function geodesicDistance(a:[number,number],b:[number,number]):number{
 const f=F_WGS84,bAxis=A_WGS84*(1-f);
 const L=(b[0]-a[0])*rad,U1=Math.atan((1-f)*Math.tan(a[1]*rad)),U2=Math.atan((1-f)*Math.tan(b[1]*rad));
 const sinU1=Math.sin(U1),cosU1=Math.cos(U1),sinU2=Math.sin(U2),cosU2=Math.cos(U2);
 let lambda=L,iter=0,sinSigma=0,cosSigma=0,sigma=0,cos2Alpha=0,cos2SigmaM=0;
 for(;iter<200;iter++){
  const sinL=Math.sin(lambda),cosL=Math.cos(lambda);
  sinSigma=Math.hypot(cosU2*sinL,cosU1*sinU2-sinU1*cosU2*cosL);
  if(sinSigma===0)return 0;
  cosSigma=sinU1*sinU2+cosU1*cosU2*cosL;sigma=Math.atan2(sinSigma,cosSigma);
  const sinAlpha=cosU1*cosU2*sinL/sinSigma;cos2Alpha=1-sinAlpha*sinAlpha;
  cos2SigmaM=cos2Alpha?cosSigma-2*sinU1*sinU2/cos2Alpha:0;
  const C=f/16*cos2Alpha*(4+f*(4-3*cos2Alpha));
  const prev=lambda;
  lambda=L+(1-C)*f*sinAlpha*(sigma+C*sinSigma*(cos2SigmaM+C*cosSigma*(-1+2*cos2SigmaM*cos2SigmaM)));
  if(Math.abs(lambda-prev)<1e-12)break;
 }
 if(iter>=200)fail('GEO_ANTIPODAL','Neredeyse karşıt kutuptaki noktalar arasında mesafe bu yöntemle hesaplanamıyor.');
 const u2=cos2Alpha*(A_WGS84*A_WGS84-bAxis*bAxis)/(bAxis*bAxis);
 const A=1+u2/16384*(4096+u2*(-768+u2*(320-175*u2))),B=u2/1024*(256+u2*(-128+u2*(74-47*u2)));
 const dSigma=B*sinSigma*(cos2SigmaM+B/4*(cosSigma*(-1+2*cos2SigmaM*cos2SigmaM)-B/6*cos2SigmaM*(-3+4*sinSigma*sinSigma)*(-3+4*cos2SigmaM*cos2SigmaM)));
 return bAxis*A*(sigma-dSigma);
}
/** Area on the WGS 84 ellipsoid through the equal-area (authalic) sphere: exact for the polygon's area mapping. */
export function ellipsoidArea(ring:[number,number][]):number{
 const e=Math.sqrt(F_WGS84*(2-F_WGS84)),e2=e*e;
 const q=(phi:number)=>{const s=Math.sin(phi);return (1-e2)*(s/(1-e2*s*s)-Math.log((1-e*s)/(1+e*s))/(2*e));};
 const qp=q(Math.PI/2),R2=A_WGS84*A_WGS84*qp/2;
 const closed=ring[0]![0]===ring[ring.length-1]![0]&&ring[0]![1]===ring[ring.length-1]![1]?ring:[...ring,ring[0]!];
 let excess=0;
 for(let i=0;i<closed.length-1;i++){
  const [l1,p1]=closed[i]!,[l2,p2]=closed[i+1]!;
  const b1=Math.asin(Math.max(-1,Math.min(1,q(p1*rad)/qp))),b2=Math.asin(Math.max(-1,Math.min(1,q(p2*rad)/qp)));
  let dl=(l2-l1)*rad;dl=Math.atan2(Math.sin(dl),Math.cos(dl));
  const t1=Math.tan(b1/2),t2=Math.tan(b2/2);
  excess+=2*Math.atan2(Math.tan(dl/2)*(t1+t2),1+t1*t2);
 }
 return Math.abs(excess)*R2;
}
const round=(v:number,d:number)=>Number(v.toFixed(d));
const decimals=(crs:Crs)=>crs.projection.kind==='geographic'?8:3;
const DATUM_NOTE='TUREF/ITRF96 ile WGS 84 burada eşit kabul edilir; aradaki fark genellikle 1 metrenin altındadır. Ölçme hassasiyeti gereken işler için kurumun onaylı dönüşümünü kullanın.';
export function geoCompute(args:Record<string,unknown>){
 const action=args.action;
 if(action==='transform'){
  const from=crsFor(args.from),to=crsFor(args.to),list=points(args.points,1000);
  const out=list.map(([x,y])=>{
   const geo=toGeographic(from,x,y);checkLonLat(geo);
   const [ox,oy]=fromGeographic(to,geo[0],geo[1]);
   return [round(ox,decimals(to)),round(oy,decimals(to))];
  });
  const mixed=[from,to].some(c=>c.projection.kind==='tm'&&c.projection.f===F_GRS80)&&[from,to].some(c=>!(c.projection.kind==='tm'&&c.projection.f===F_GRS80));
  return {action,from:'EPSG:'+from.code+' '+from.name,to:'EPSG:'+to.code+' '+to.name,order:'[x, y]; EPSG:4326 için [boylam, enlem]',points:out,...(mixed?{note:DATUM_NOTE}:{}),computed:'Hafize sunucusunda hesaplandı; ağ çağrısı yok.'};
 }
 if(action==='distance'){
  const crs=crsFor(args.crs??4326),list=points(args.points,1000,2).map(([x,y])=>{const g=toGeographic(crs,x,y);checkLonLat(g);return g;});
  const legs=list.slice(1).map((p,i)=>geodesicDistance(list[i]!,p));
  const total=legs.reduce((a,b)=>a+b,0);
  return {action,crs:'EPSG:'+crs.code,metres:round(total,3),kilometres:round(total/1000,6),legs:legs.length>1?legs.map(v=>round(v,3)):undefined,method:'WGS 84 elipsoidi üzerinde jeodezik (Vincenty)'};
 }
 if(action==='area'){
  const crs=crsFor(args.crs??4326),ring=points(args.points,2000,3).map(([x,y])=>{const g=toGeographic(crs,x,y);checkLonLat(g);return g;});
  const area=ellipsoidArea(ring),closed=[...ring,ring[0]!];
  const perimeter=closed.slice(1).reduce((sum,p,i)=>sum+geodesicDistance(closed[i]!,p),0);
  return {action,crs:'EPSG:'+crs.code,squareMetres:round(area,2),hectares:round(area/1e4,4),squareKilometres:round(area/1e6,6),perimeterMetres:round(perimeter,3),method:'WGS 84 elipsoidi üzerinde eşit alanlı küreye aktarılarak (kenarlar büyük daire); kendi kendini kesen poligonda sonuç anlamsızdır.'};
 }
 return fail('GEO_ACTION_INVALID','action transform, distance veya area olmalı.');
}
