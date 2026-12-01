import * as THREE from 'three';
// Four user-selected table corners. A projective registration is screen-space,
// not SLAM; movement of the phone requires recalibration.
export function mapQuad(points,u,v){
  const [a,b,c,d]=points;
  const dx=b.x-c.x,dy=b.y-c.y,ex=d.x-c.x,ey=d.y-c.y;
  const sx=a.x-b.x+c.x-d.x,sy=a.y-b.y+c.y-d.y,det=dx*ey-dy*ex;
  if(Math.abs(det)<1e-8)return null;
  const g=(sx*ey-sy*ex)/det,h=(dx*sy-dy*sx)/det;
  const w=1+g*u+h*v;
  if(Math.abs(w)<1e-8)return null;
  return {x:(a.x+(b.x-a.x+g*b.x)*u+(d.x-a.x+h*d.x)*v)/w,y:(a.y+(b.y-a.y+g*b.y)*u+(d.y-a.y+h*d.y)*v)/w};
}
export function validQuad(p){
  if(p.length!==4||p.some(q=>!Number.isFinite(q.x)||!Number.isFinite(q.y)))return false;
  const cross=(a,b,c)=>(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
  const turns=p.map((a,i)=>cross(a,p[(i+1)%4],p[(i+2)%4]));
  return turns.every(t=>t>.003)||turns.every(t=>t<-.003);
}
export class SurfaceTracker{
  constructor(game){this.game=game;this.tableBounds={width:1.5,height:1};this.tableCenter=new THREE.Vector3();this.tableNormal=new THREE.Vector3(0,1,0);this.points=[];this.isCalibrated=false;}
  async init(){}
  reset(){this.points=[];this.isCalibrated=false;this.game.renderer.domElement.style.transform='';}
  calibrate(points){
    if(!validQuad(points))return false;
    this.points=points.map(p=>({...p}));this.isCalibrated=true;this.applyProjection();return true;
  }
  // Warp the camera's projected arena quadrilateral onto the selected screen quad.
  applyProjection(){
    if(!this.isCalibrated)return;
    const w=innerWidth,h=innerHeight,camera=this.game.camera;
    camera.updateMatrixWorld(true);
    const a=this.tableBounds.width/2,b=this.tableBounds.height/2;
    const from=[[-a,-b],[a,-b],[a,b],[-a,b]].map(([x,z])=>{
      const p=new THREE.Vector3(x,0,z).project(camera);return {x:(p.x+1)*w/2,y:(1-p.y)*h/2};
    });
    const to=this.points.map(p=>({x:p.x*w,y:p.y*h}));
    // Eight linear equations solve the homography from projected pixel coordinates.
    const M=from.flatMap((p,i)=>{const q=to[i];return [[p.x,p.y,1,0,0,0,-q.x*p.x,-q.x*p.y,q.x],[0,0,0,p.x,p.y,1,-q.y*p.x,-q.y*p.y,q.y]];});
    for(let i=0;i<8;i++){
      let k=i;for(let j=i+1;j<8;j++)if(Math.abs(M[j][i])>Math.abs(M[k][i]))k=j;
      if(Math.abs(M[k][i])<1e-9)return;
      [M[i],M[k]]=[M[k],M[i]];const n=M[i][i];M[i]=M[i].map(v=>v/n);
      for(let j=0;j<8;j++)if(j!==i){const n=M[j][i];M[j]=M[j].map((v,k)=>v-n*M[i][k]);}
    }
    const [A,B,C,D,E,F,G,H]=M.map(r=>r[8]);
    const canvas=this.game.renderer.domElement;canvas.style.transformOrigin='0 0';canvas.style.transform='matrix3d('+[A,D,0,G,B,E,0,H,0,0,1,0,C,F,0,1].join(',')+')';
  }
  screenToTableWorld(x,y){
    if(!this.isCalibrated)return null;
    // Invert the same mapping by Newton iteration on the calibrated quad.
    const target={x:x/innerWidth,y:y/innerHeight};let u=.5,v=.5;
    for(let i=0;i<12;i++){
      const p=mapQuad(this.points,u,v),a=mapQuad(this.points,u+.0001,v),b=mapQuad(this.points,u,v+.0001);if(!p||!a||!b)return null;
      const dx=target.x-p.x,dy=target.y-p.y;
      const ax=(a.x-p.x)*10000,ay=(a.y-p.y)*10000,bx=(b.x-p.x)*10000,by=(b.y-p.y)*10000,det=ax*by-ay*bx;
      if(Math.abs(det)<1e-8)return null;
      u+=(dx*by-dy*bx)/det;v+=(ax*dy-ay*dx)/det;
      if(Math.abs(dx)+Math.abs(dy)<.00001)break;
    }
    if(!Number.isFinite(u)||!Number.isFinite(v)||u<-.25||u>1.25||v<-.25||v>1.25)return null;
    return new THREE.Vector3((u-.5)*this.tableBounds.width,0,(v-.5)*this.tableBounds.height);
  }
  getRandomEdgeSpawnPosition(){
    const w=this.tableBounds.width/2,h=this.tableBounds.height/2,n=Math.random()*2-1;
    return [new THREE.Vector3(n*w,-.15,-h),new THREE.Vector3(w,-.15,n*h),new THREE.Vector3(n*w,-.15,h),new THREE.Vector3(-w,-.15,n*h)][Math.floor(Math.random()*4)];
  }
  update(){}
  cleanup(){this.reset();}
}
