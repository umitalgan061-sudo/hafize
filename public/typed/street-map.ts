// Only the administrator's explicitly browsed public map viewport controls tile URLs.
import {isDisplayableSharedPoint,isFreshSharedPoint} from './admin-map-selection.ts';
const TILE=256,MAX_LAT=85.05112878;
// Fixed public city center, unrelated to any account or device record.
export const STREET_DEFAULT={lat:39.92,lng:32.85,zoom:13};
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export function worldPixel(lat:number,lng:number,z:number){
 const scale=TILE*2**z;
 const phi=clamp(lat,-MAX_LAT,MAX_LAT)*Math.PI/180;
 return {x:(lng+180)/360*scale,y:(1-Math.asinh(Math.tan(phi))/Math.PI)/2*scale};
}
export function tileUrl(z:number,x:number,y:number){
 if(!Number.isInteger(z)||z<0||z>19||!Number.isInteger(x)||!Number.isInteger(y)||y<0||y>=2**z)return null;
 const n=2**z;
 return 'https://tile.openstreetmap.org/'+z+'/'+((x%n+n)%n)+'/'+y+'.png';
}
export function visibleTiles(center:{x:number;y:number},width:number,height:number,z:number){
 const left=Math.round(center.x-width/2),top=Math.round(center.y-height/2),tiles:{x:number;y:number;left:number;top:number;url:string}[]=[];
 for(let y=Math.floor(top/TILE);y<=Math.floor((top+height-1)/TILE);y++){
  for(let x=Math.floor(left/TILE);x<=Math.floor((left+width-1)/TILE);x++){
   const url=tileUrl(z,x,y);if(url)tiles.push({x,y,left:x*TILE-left,top:y*TILE-top,url});
   if(tiles.length>=96)return tiles;
  }
 }
 return tiles;
}
type Point={sub:string;email?:string;device?:string;lat:number;lng:number;loc_at:number;loc_src:string;loc_acc?:number;loc_persistent?:boolean};
export function publicSelectionViewport(point:{lat:number;lng:number},viewport:{x:number;y:number},width:number,height:number,z:number){
 const p=worldPixel(point.lat,point.lng,z),scale=TILE*2**z;
 const dx=((p.x-viewport.x+scale/2)%scale+scale)%scale-scale/2;
 if(Math.abs(dx)<=Math.max(0,width/2-24)&&Math.abs(p.y-viewport.y)<=Math.max(0,height/2-24))return null;
 // Fixed public world overview; no tile request is centered on a private point.
 const zoom=clamp(Math.floor(Math.log2(Math.max(1,Math.min(width,height)-48)/TILE)),0,2);
 return {zoom,center:worldPixel(0,0,zoom)};
}
// Select only predetermined public viewports; never transmit an individual
// device's exact position to the tile provider during automatic fitting.
export function publicOverviewViewport(points:Point[],width:number,height:number,now=Date.now()){
 const shared=points.filter(p=>isDisplayableSharedPoint(p,now));
 const candidates=[...([13,12,11,10].map(zoom=>({...STREET_DEFAULT,zoom}))),...([7,6,5,4].map(zoom=>({lat:39,lng:35,zoom}))),{lat:0,lng:0,zoom:1},{lat:0,lng:0,zoom:0}];
 if(!shared.length)return {zoom:STREET_DEFAULT.zoom,center:worldPixel(STREET_DEFAULT.lat,STREET_DEFAULT.lng,STREET_DEFAULT.zoom)};
 for(const candidate of candidates){
  const z=candidate.zoom,c=worldPixel(candidate.lat,candidate.lng,z),scale=TILE*2**z;
  const pad=z===0?8:48;
  if(shared.every(p=>{const q=worldPixel(p.lat,p.lng,z);const dx=((q.x-c.x+scale/2)%scale+scale)%scale-scale/2;return Math.abs(dx)<=Math.max(0,width/2-pad)&&Math.abs(q.y-c.y)<=Math.max(0,height/2-pad);}))return {zoom:z,center:c};
 }
 return {zoom:0,center:worldPixel(0,0,0)};
}
let zoom=STREET_DEFAULT.zoom,center=worldPixel(STREET_DEFAULT.lat,STREET_DEFAULT.lng,zoom);
let cleanup:(()=>void)|null=null;
export function disposeStreetMap(){cleanup?.();cleanup=null;}
export function renderStreetMap(host:HTMLElement,points:Point[],selected:string,onSelect:(p:Point)=>void,ownPoint?:{lat:number;lng:number;at:number}|null,focusRequested=false,ownSelected=false,fitRequested=false){
 disposeStreetMap();
 host.replaceChildren();host.dataset.mapReady='street-loading';
 const tileLayer=document.createElement('div');tileLayer.className='street-tiles';
 const overlay=document.createElement('div');overlay.className='street-points';
 const controls=document.createElement('div');controls.className='geo-map-controls';
 const status=document.createElement('div');status.className='street-map-status';status.setAttribute('role','status');
 const credits=document.createElement('div');credits.className='street-attribution';credits.append('© ');
 const osm=document.createElement('a');osm.href='https://www.openstreetmap.org/copyright';osm.target='_blank';osm.rel='noopener noreferrer';osm.textContent='OpenStreetMap katkıcıları';credits.append(osm);
 host.append(tileLayer,overlay,controls,status,credits);
 const tiles=new Map<string,HTMLImageElement>();let dead=false,failed=0,drawPending=0;
 function draw(){
  if(dead||!host.isConnected||host.clientWidth<1||host.clientHeight<1)return;
  const w=host.clientWidth,h=host.clientHeight;
  if(fitRequested){fitRequested=false;const fit=publicOverviewViewport(points,w,h);zoom=fit.zoom;center=fit.center;focusRequested=false;}
  if(focusRequested){focusRequested=false;const target=points.find(p=>p.sub===selected&&isDisplayableSharedPoint(p));if(target){const fallback=publicSelectionViewport(target,center,w,h,zoom);if(fallback){zoom=fallback.zoom;center=fallback.center;}}}
  const scale=TILE*2**zoom;
  center.x=((center.x%scale)+scale)%scale;center.y=clamp(center.y,0,scale);
  const visible=visibleTiles(center,w,h,zoom),keep=new Set<string>();
  for(const tile of visible){
   const key=zoom+':'+tile.x+':'+tile.y;keep.add(key);
   let img=tiles.get(key);
   if(!img){img=document.createElement('img');img.alt='';img.draggable=false;img.referrerPolicy='origin';img.decoding='async';img.onload=()=>{if(!dead){host.dataset.mapReady='street';status.textContent='Sokak haritası · Yakınlık '+zoom+'/19';}};img.onerror=()=>{if(!dead){failed++;status.textContent='Bazı harita parçaları yüklenemedi. Çevrimiçi bağlantıyı kontrol et.';}};img.src=tile.url;tiles.set(key,img);tileLayer.append(img);}
   img.style.left=tile.left+'px';img.style.top=tile.top+'px';
  }
  for(const [key,img] of tiles){if(!keep.has(key)){img.remove();tiles.delete(key);}}
  overlay.replaceChildren();
  // Coordinates stay in this layer. They never become tile URL inputs.
  for(const point of points){
   if(!isDisplayableSharedPoint(point))continue;
   const p=worldPixel(point.lat,point.lng,zoom);
   let dx=p.x-center.x;if(dx>scale/2)dx-=scale;if(dx<-scale/2)dx+=scale;
   const x=dx+center.x-Math.round(center.x-w/2),y=p.y-Math.round(center.y-h/2);
   if(x<0||x>w||y<0||y>h)continue;
   const marker=document.createElement('button');marker.type='button';marker.className='street-marker'+(point.sub===selected?' selected':'')+(!isFreshSharedPoint(point)?' stale':'');marker.setAttribute('aria-pressed',String(point.sub===selected));marker.style.left=x+'px';marker.style.top=y+'px';
   marker.title=(point.device||'Paylaşılan cihaz konumu')+(isFreshSharedPoint(point)?' · Güncel':' · Son bilinen (eski)');marker.setAttribute('aria-label',marker.title);marker.onclick=()=>onSelect(point);overlay.append(marker);
  }
  if(!failed)status.textContent='Sokak haritası · Yakınlık '+zoom+'/19';
 }
 function schedule(){if(drawPending)cancelAnimationFrame(drawPending);drawPending=requestAnimationFrame(()=>{drawPending=0;draw();});}
 function changeZoom(delta:number){const next=clamp(zoom+delta,0,19),factor=2**(next-zoom);center={x:center.x*factor,y:center.y*factor};zoom=next;failed=0;draw();}
 function button(label:string,title:string,fn:()=>void){const b=document.createElement('button');b.type='button';b.textContent=label;b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;controls.append(b);}
 button('+','Yakınlaştır',()=>changeZoom(1));button('−','Uzaklaştır',()=>changeZoom(-1));
 button('Tümü','Tüm paylaşılan konumları haritaya sığdır',()=>{fitRequested=true;draw();});
 button('TR','Türkiye görünümü',()=>{zoom=6;center=worldPixel(39,35,zoom);draw();});
 button('ANK','Ankara şehir merkezi',()=>{zoom=12;center=worldPixel(39.92,32.85,zoom);draw();});
 // Only the administrator's own explicitly shared point may be used to center a tile view,
 // and only after a separate informed click. Never center from other account coordinates.
 const selectedOwn=ownSelected?points.find(p=>p.sub===selected&&isDisplayableSharedPoint(p)):undefined;
 if(selectedOwn)button('◎','Seçili kendi cihazıma yaklaş',()=>{if(!isDisplayableSharedPoint(selectedOwn))return;if(!confirm('Kendi cihazının konumunun çevresindeki harita alanı OpenStreetMap üzerinden yüklenecek. Devam edilsin mi?'))return;zoom=17;center=worldPixel(selectedOwn.lat,selectedOwn.lng,zoom);draw();});
 if(ownPoint)button('⌖','Kendi konumuma yaklaş',()=>{if(Date.now()-ownPoint.at>15*60*1000)return;if(!confirm('Kendi konumunun çevresindeki harita alanı OpenStreetMap üzerinden yüklenecek. Devam edilsin mi?'))return;zoom=17;center=worldPixel(ownPoint.lat,ownPoint.lng,zoom);draw();});
 let drag:{id:number;x:number;y:number;cx:number;cy:number}|null=null;
 const start=(e:PointerEvent)=>{if(!e.isPrimary||e.button!==0||(e.target as Element).closest('button,a'))return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,cx:center.x,cy:center.y};host.setPointerCapture(e.pointerId);};
 const move=(e:PointerEvent)=>{if(drag?.id!==e.pointerId)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;tileLayer.style.transform='translate('+dx+'px,'+dy+'px)';overlay.style.transform=tileLayer.style.transform;};
 const end=(e:PointerEvent)=>{if(drag?.id!==e.pointerId)return;center={x:drag.cx-(e.clientX-drag.x),y:drag.cy-(e.clientY-drag.y)};drag=null;tileLayer.style.transform='';overlay.style.transform='';draw();};
 const cancel=(e:PointerEvent)=>{if(drag?.id!==e.pointerId)return;drag=null;tileLayer.style.transform='';overlay.style.transform='';draw();};
 const wheel=(e:WheelEvent)=>{e.preventDefault();if(Math.abs(e.deltaY)>0)changeZoom(e.deltaY<0?1:-1);};
 let wheelTimer=0;
 const throttledWheel=(e:WheelEvent)=>{if(e.defaultPrevented||e.ctrlKey||e.metaKey)return;e.preventDefault();if(wheelTimer)return;wheel(e);wheelTimer=window.setTimeout(()=>{wheelTimer=0;},220);};
 const keyboard=(e:KeyboardEvent)=>{if(e.target!==host)return;const step=100;if(e.key==='+'||e.key==='=')changeZoom(1);else if(e.key==='-')changeZoom(-1);else if(e.key==='ArrowLeft')center.x-=step;else if(e.key==='ArrowRight')center.x+=step;else if(e.key==='ArrowUp')center.y-=step;else if(e.key==='ArrowDown')center.y+=step;else return;e.preventDefault();schedule();};
 host.tabIndex=0;host.addEventListener('pointerdown',start);host.addEventListener('pointermove',move);host.addEventListener('pointerup',end);host.addEventListener('pointercancel',cancel);host.addEventListener('wheel',throttledWheel,{passive:false});host.addEventListener('keydown',keyboard);
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):null;observer?.observe(host);draw();
 cleanup=()=>{dead=true;observer?.disconnect();if(drawPending)cancelAnimationFrame(drawPending);clearTimeout(wheelTimer);host.removeEventListener('pointerdown',start);host.removeEventListener('pointermove',move);host.removeEventListener('pointerup',end);host.removeEventListener('pointercancel',cancel);host.removeEventListener('wheel',throttledWheel);host.removeEventListener('keydown',keyboard);tileLayer.replaceChildren();overlay.replaceChildren();};
}
