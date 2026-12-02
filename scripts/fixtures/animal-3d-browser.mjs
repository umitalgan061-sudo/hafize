import * as THREE from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {createAnimal3DRenderer} from '../../public/typed/animal-3d-renderer.ts';
import {rigPose} from '../../public/typed/realistic-animal-rig.ts';

// Synthetic asymmetric test geometry only; never an approved animal asset.
async function main(){
 const scene=new THREE.Scene(),geometry=new THREE.BoxGeometry(.8,1.3,.45);
 const count=geometry.attributes.position.count;
 const joints=new Uint16Array(count*4),weights=new Float32Array(count*4);
 for(let i=0;i<count;i++){joints[i*4]=geometry.attributes.position.getY(i)>0?1:0;weights[i*4]=1;}
 geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(joints,4));
 geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
 const textureCanvas=document.createElement('canvas');textureCanvas.width=textureCanvas.height=4;
 const ctx=textureCanvas.getContext('2d');ctx.fillStyle='#f47724';ctx.fillRect(0,0,4,4);ctx.fillStyle='#29130a';ctx.fillRect(0,0,2,4);
 const texture=new THREE.CanvasTexture(textureCanvas);
 const mesh=new THREE.SkinnedMesh(geometry,new THREE.MeshStandardMaterial({map:texture,roughness:.8}));
 const root=new THREE.Bone(),tip=new THREE.Bone();root.name='Root';tip.name='Tip';tip.position.y=.2;root.add(tip);mesh.add(root);scene.add(mesh);mesh.updateMatrixWorld(true);mesh.bind(new THREE.Skeleton([root,tip]));
 const q=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),.55);
 const clip=(name,values)=>new THREE.AnimationClip(name,2,[new THREE.QuaternionKeyframeTrack('Tip.quaternion',[0,1,2],values)]);
 const clips=[new THREE.AnimationClip('Idle',2.13,[new THREE.QuaternionKeyframeTrack('Tip.quaternion',[0,1.065,2.13],[0,0,0,1,...q.toArray(),0,0,0,1])]),clip('Walk',[0,0,0,1,...q.toArray(),0,0,0,1])];
 const bytes=await new GLTFExporter().parseAsync(scene,{binary:true,animations:clips});
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
 const asset={id:'tiger',path:'/avatars/realistic-3d/tiger.glb',sha256:hash,bytes:bytes.byteLength,author:'Hafize synthetic test',source:'https://example.invalid/fixture',license:'CC0-1.0',clips:['idle','walk']};
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async (url,options)=>{if(url===asset.path)return new Response(bytes);return originalFetch(url,options);};
 let r;
 try{
  r=await createAnimal3DRenderer(asset,'high');
  const canvas=document.createElement('canvas');canvas.width=canvas.height=192;const c=canvas.getContext('2d',{willReadFrequently:true});
  const capture=(time,walk=0)=>{const p=rigPose('tiger',0,'normal');p.stage={...p.stage,walk};r.draw(p,time);c.clearRect(0,0,192,192);c.drawImage(r.canvas,0,0,192,192);return c.getImageData(0,0,192,192).data;};
  const delta=(a,b)=>a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length;
  const first=capture(0);let opaque=0,clear=0;for(let i=3;i<first.length;i+=4){if(first[i]>180)opaque++;if(first[i]===0)clear++;}
  if(opaque<500||clear<500)throw Error('3D silhouette '+opaque+' '+clear);
  if(delta(first,capture(1,1))<.25)throw Error('skeletal animation did not change pixels');
  if(delta(first,capture(41))<.25)throw Error('half turn did not change pixels');
  // Compare equal clip phase at the completed turn, rather than requiring idle motion to freeze.
  const phase=47*85/180;const samePhase=(phase-Math.floor(phase))*180/85;
  if(delta(capture(samePhase),capture(47))>.15)throw Error('full turn seam mismatch');
  if(delta(first,capture(180))>.15)throw Error('180s seam mismatch');
  let rejected=false;try{await createAnimal3DRenderer({...asset,sha256:'0'.repeat(64)},'high');}catch(e){rejected=String(e).includes('ANIMAL_ASSET_HASH');}
  if(!rejected)throw Error('bad hash not rejected');
  document.body.textContent='ANIMAL_3D_BROWSER_OK';
 }finally{r?.dispose();r?.dispose();globalThis.fetch=originalFetch;mesh.skeleton.dispose();geometry.dispose();mesh.material.dispose();texture.dispose();}
}
window.addEventListener('error',e=>{document.body.textContent='ANIMAL_3D_BROWSER_FAILED '+e.message;});
window.addEventListener('unhandledrejection',e=>{document.body.textContent='ANIMAL_3D_BROWSER_FAILED '+e.reason;});
main().catch(e=>{document.body.textContent='ANIMAL_3D_BROWSER_FAILED '+(e?.stack||e);});
