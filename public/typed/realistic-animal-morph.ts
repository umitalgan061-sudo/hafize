/** Motion-compensated in-betweens for the original art.
 * The alpha-aware local displacement field aligns edges/texture before blending,
 * so the animal does not briefly become two overlapping translucent silhouettes.
 * No network, external model or GPU required; caches are bounded.
 */
const CELL=320,GRID=9,SMALL=80,STEP=SMALL/(GRID-1);
const bound=(v:number,l:number,h:number)=>Math.max(l,Math.min(h,v));
type Source={pixels:Uint8ClampedArray;features:Float32Array;size:number};
type Pair={a:Source;b:Source;forward:Float32Array;backward:Float32Array};
const sources=new WeakMap<HTMLImageElement,Map<string,Source>>();
const pairs=new Map<string,Pair>();
const output=new Map<string,HTMLCanvasElement>();
function keep<K,V>(map:Map<K,V>,key:K,value:V,limit:number){map.delete(key);map.set(key,value);while(map.size>limit)map.delete(map.keys().next().value!);return value;}
function source(image:HTMLImageElement,row:number,frame:number,size:number):Source{
 let map=sources.get(image);if(!map){map=new Map();sources.set(image,map);}
 const key=row+':'+frame+':'+size;const existing=map.get(key);if(existing)return existing;
 const c=document.createElement('canvas');c.width=c.height=size;const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('morph-source');
 ctx.drawImage(image,frame*CELL,row*CELL,CELL,CELL,0,0,size,size);const pixels=ctx.getImageData(0,0,size,size).data;
 c.width=c.height=SMALL;ctx.drawImage(image,frame*CELL,row*CELL,CELL,CELL,0,0,SMALL,SMALL);const rgba=ctx.getImageData(0,0,SMALL,SMALL).data;
 const features=new Float32Array(SMALL*SMALL*2);
 for(let i=0;i<SMALL*SMALL;i++){const k=i*4,a=rgba[k+3]!/255;features[i*2]=a;features[i*2+1]=a*(rgba[k]!*.28+rgba[k+1]!*.56+rgba[k+2]!*.16)/255;}
 const value={pixels,features,size};return keep(map,key,value,36);
}
function field(a:Source,b:Source){
 const out=new Float32Array(GRID*GRID*2);
 const at=(f:Float32Array,x:number,y:number,k:number)=>x<0||x>=SMALL||y<0||y>=SMALL?0:f[(y*SMALL+x)*2+k]!;
 for(let gy=0;gy<GRID;gy++)for(let gx=0;gx<GRID;gx++){
  const x=Math.min(SMALL-1,Math.round(gx*STEP)),y=Math.min(SMALL-1,Math.round(gy*STEP));
  let mass=0;for(let j=-4;j<=4;j+=2)for(let i=-4;i<=4;i+=2)mass+=at(a.features,x+i,y+j,0);
  if(mass<.55)continue;
  const error=(dx:number,dy:number)=>{let e=.012*(dx*dx+dy*dy);for(let j=-4;j<=4;j+=2)for(let i=-4;i<=4;i+=2){
   const aa=at(a.features,x+i,y+j,0),bb=at(b.features,x+i+dx,y+j+dy,0);
   e+=Math.abs(aa-bb)*1.3+Math.abs(at(a.features,x+i,y+j,1)-at(b.features,x+i+dx,y+j+dy,1))*2;
  }return e;};
  let dx=0,dy=0,best=error(0,0);
  for(let j=-10;j<=10;j+=2)for(let i=-10;i<=10;i+=2){const e=error(i,j);if(e<best){best=e;dx=i;dy=j;}}
  const cx=dx,cy=dy;
  for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){const e=error(cx+i,cy+j);if(e<best){best=e;dx=cx+i;dy=cy+j;}}
  const k=(gy*GRID+gx)*2;out[k]=dx;out[k+1]=dy;
 }
 // Regularize local matches; limit implausible shear at the edges of each patch.
 const smooth=new Float32Array(out.length);
 for(let y=0;y<GRID;y++)for(let x=0;x<GRID;x++)for(let k=0;k<2;k++){
  const idx=(y*GRID+x)*2+k;let n=out[idx]!*4,w=4;
  for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){const xx=x+dx!,yy=y+dy!;if(xx<0||xx>=GRID||yy<0||yy>=GRID)continue;n+=out[(yy*GRID+xx)*2+k]!;w++;}
  smooth[idx]=n/w;
 }
 return smooth;
}
function flow(f:Float32Array,x:number,y:number,size:number,k:number){
 const xx=bound(x/(size-1)*(GRID-1),0,GRID-1),yy=bound(y/(size-1)*(GRID-1),0,GRID-1);
 const ix=Math.min(GRID-2,Math.floor(xx)),iy=Math.min(GRID-2,Math.floor(yy)),u=xx-ix,v=yy-iy;
 const off=(iy*GRID+ix)*2+k;
 return ((f[off]!*(1-u)+f[off+2]!*u)*(1-v)+(f[off+GRID*2]!*(1-u)+f[off+GRID*2+2]!*u)*v)*size/SMALL;
}
function sample(s:Source,x:number,y:number,out:Float32Array){
 const n=s.size;out.fill(0);if(x<0||y<0||x>n-1||y>n-1)return;
 const ix=Math.min(n-2,Math.floor(x)),iy=Math.min(n-2,Math.floor(y)),u=x-ix,v=y-iy,off=(iy*n+ix)*4;
 const pixels=s.pixels;
 for(let j=0;j<2;j++)for(let i=0;i<2;i++){
  const w=(i?u:1-u)*(j?v:1-v),k=off+(j*n+i)*4,a=pixels[k+3]!/255*w;
  out[0]=out[0]!+pixels[k]!*a;out[1]=out[1]!+pixels[k+1]!*a;out[2]=out[2]!+pixels[k+2]!*a;out[3]=out[3]!+a;
 }
}
let imageSerial=0;const imageIds=new WeakMap<HTMLImageElement,number>();
/** Returns a single premultiplied-alpha, motion-aligned intermediate canvas.
 * Quantization is deliberately fine (60 steps), not six rapidly swapped poses. */
export function morphFrame(image:HTMLImageElement,row:number,from:number,to:number,mix:number,quality:string):HTMLCanvasElement|null{
 if(from===to||mix<=0||mix>=1)return null;
 const size=quality==='low'?160:quality==='ultra'?256:224;
 let id=imageIds.get(image);if(id===undefined){id=++imageSerial;imageIds.set(image,id);}
 const lo=Math.min(from,to),hi=Math.max(from,to),steps=quality==='low'?36:60;
 const level=bound(Math.round((from===lo?mix:1-mix)*steps),1,steps-1),t=level/steps;
 const key=[id,row,lo,hi,size].join(':'),frameKey=key+':'+level;
 const found=output.get(frameKey);if(found)return keep(output,frameKey,found,32);
 let pair=pairs.get(key);if(!pair){const a=source(image,row,lo,size),b=source(image,row,hi,size);pair={a,b,forward:field(a,b),backward:field(b,a)};}
 keep(pairs,key,pair,12);
 const c=document.createElement('canvas');c.width=c.height=size;const ctx=c.getContext('2d');if(!ctx)throw Error('morph-output');
 const pixels=ctx.createImageData(size,size),p=pixels.data,left=new Float32Array(4),right=new Float32Array(4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const fx=flow(pair.forward,x,y,size,0),fy=flow(pair.forward,x,y,size,1),bx=flow(pair.backward,x,y,size,0),by=flow(pair.backward,x,y,size,1);
  sample(pair.a,x-fx*t,y-fy*t,left);sample(pair.b,x-bx*(1-t),y-by*(1-t),right);
  const a=left[3]!*(1-t)+right[3]!*t,k=(y*size+x)*4;
  if(a<.003)continue;
  p[k]=(left[0]!*(1-t)+right[0]!*t)/a;p[k+1]=(left[1]!*(1-t)+right[1]!*t)/a;p[k+2]=(left[2]!*(1-t)+right[2]!*t)/a;p[k+3]=a*255;
 }
 ctx.putImageData(pixels,0,0);return keep(output,frameKey,c,32);
}
