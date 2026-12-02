// @mediapipe/hands ships its Hands constructor only as a classic (UMD) script
// that assigns to the global scope; the npm module has no usable ESM/bundled
// export. So we load the vendored hands.js once and read window.Hands from it.
const HANDS_BASE=import.meta.env.DEV?'/node_modules/@mediapipe/hands/':'mediapipe-hands/';
let handsScriptPromise=null;
function loadHandsConstructor(){
  if(globalThis.Hands)return Promise.resolve(globalThis.Hands);
  handsScriptPromise=handsScriptPromise??new Promise((resolve,reject)=>{
    const src=new URL(HANDS_BASE+'hands.js',document.baseURI).href;
    const script=document.createElement('script');
    script.src=src;script.async=true;script.crossOrigin='anonymous';
    script.onload=()=>globalThis.Hands?resolve(globalThis.Hands):reject(Error('El takip motoru yüklendi ama bulunamadı'));
    script.onerror=()=>reject(Error('El takip motoru indirilemedi'));
    document.head.append(script);
  });
  return handsScriptPromise;
}
export class HandTracker{
  constructor(game){this.game=game;this.samples=new Map();this.tracking=false;this.busy=false;this.generation=0;this.lastFrame=0;}
  async init(){
    const Hands=await loadHandsConstructor();
    if(typeof Hands!=='function')throw Error('El takip motoru yüklenemedi');
    this.hands=new Hands({locateFile:file=>new URL(HANDS_BASE+file,document.baseURI).href});
    this.hands.setOptions({maxNumHands:2,modelComplexity:0,minDetectionConfidence:.65,minTrackingConfidence:.65,selfieMode:false});
    this.hands.onResults(r=>this.onResults(r));
  }
  startTracking(video){this.video=video;this.tracking=true;this.generation++;}
  stopTracking(){this.tracking=false;this.generation++;this.samples.clear();}
  onResults(results){
    if(!this.tracking)return;
    const now=performance.now(),seen=new Set();
    (results.multiHandLandmarks??[]).forEach((p,i)=>{
      const id=results.multiHandedness?.[i]?.label??String(i);seen.add(id);
      const distance=(a,b)=>Math.hypot(p[a].x-p[b].x,p[a].y-p[b].y);
      const ratio=distance(4,8)/Math.max(.025,distance(0,9));
      const screen=this.game.arManager.screenPoint((p[4].x+p[8].x)/2,(p[4].y+p[8].y)/2);
      const world=screen&&this.game.surfaceTracker.screenToTableWorld(screen.x,screen.y);
      if(!world){this.samples.delete(id);return;}
      const old=this.samples.get(id),dt=old?Math.max(.02,(now-old.at)/1000):.04;
      if(old)world.lerp(old.position,.3);
      const velocity=old?world.clone().sub(old.position).divideScalar(dt).clampLength(0,4):world.clone().set(0,0,0);
      const pinch=old?.pinch?ratio<.42:ratio<.26;
      const open=[8,12,16,20].every((tip,j)=>distance(0,tip)>distance(0,[6,10,14,18][j])*1.12);
      this.samples.set(id,{id,position:world,velocity,pinch,open,at:now});
    });
    for(const id of this.samples.keys())if(!seen.has(id))this.samples.delete(id);
  }
  update(){
    const now=performance.now();if(!this.tracking||this.busy||now-this.lastFrame<65||!this.video||this.video.readyState<2)return;
    this.lastFrame=now;this.busy=true;const generation=this.generation;
    this.hands.send({image:this.video}).catch(()=>{
      if(generation===this.generation){this.stopTracking();this.game.uiManager.showToast('El takibi kullanılamıyor. Dokunmatik kontrol açık.','error');}
    }).finally(()=>{this.busy=false;});
  }
  getSamples(){const now=performance.now();return [...this.samples.values()].filter(s=>now-s.at<250);}
  cleanup(){this.stopTracking();this.hands?.close?.();}
}
