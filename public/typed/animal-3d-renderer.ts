import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {animal3DClipWeights,animal3DHeading,animal3DActionTime,animal3DTurnActivity,type AnimalClip} from './animal-3d-motion.ts';
import {loadVerifiedAnimalAsset,type AnimalAsset} from './animal-3d-assets.ts';
import type {RigPose} from './realistic-animal-rig.ts';

const SIZE=512;
const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').split(' ');
function disposeModel(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 root.traverse((o:THREE.Object3D)=>{
  if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}
  if(o instanceof THREE.SkinnedMesh)o.skeleton.dispose();
 });
 for(const m of materials){for(const v of Object.values(m))if(v instanceof THREE.Texture)textures.add(v);m.dispose();}
 for(const g of geometries)g.dispose();for(const t of textures){t.source.data?.close?.();t.dispose();}
}
export async function createAnimal3DRenderer(asset:AnimalAsset,quality:string,signal?:AbortSignal){
 const verified=await loadVerifiedAnimalAsset(asset,signal);
 if(signal?.aborted)throw Error('ANIMAL_3D_ABORTED');
 const manager=new THREE.LoadingManager();
 manager.setURLModifier(url=>{if(!url.startsWith('blob:')&&!url.startsWith('data:'))throw Error('ANIMAL_3D_EXTERNAL_RESOURCE');return url;});
 const gltf=await new GLTFLoader(manager).parseAsync(verified.bytes.buffer,'');
 const model=gltf.scene;let renderer:THREE.WebGLRenderer|undefined;
 try{
  if(signal?.aborted)throw Error('ANIMAL_3D_ABORTED');
  let skinned=false;model.traverse(o=>{if(o instanceof THREE.SkinnedMesh)skinned=true;});
  if(!skinned)throw Error('ANIMAL_3D_SKIN');
  const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
  const extent=Math.max(size.x,size.y,size.z);
  if(!Number.isFinite(extent)||extent<1e-6)throw Error('ANIMAL_3D_BOUNDS');
  const pivot=new THREE.Group();pivot.add(model);model.position.sub(new THREE.Vector3(center.x,bounds.min.y,center.z));pivot.scale.setScalar(1.65/extent);
  const scene=new THREE.Scene();scene.add(pivot);
  const key=new THREE.DirectionalLight(0xffeee2,2.3);key.position.set(3,5,4);
  const fill=new THREE.DirectionalLight(0xe5eeff,1.1);fill.position.set(-4,2,1);
  const rim=new THREE.DirectionalLight(0xffd6b4,1.7);rim.position.set(1,3,-4);
  scene.add(key,fill,rim,new THREE.HemisphereLight(0xffffff,0x5b4539,1.4));
  const camera=new THREE.PerspectiveCamera(34,1,.1,30);camera.position.set(3,2.0,4.4);camera.lookAt(0,.8,0);
  renderer=new THREE.WebGLRenderer({alpha:true,antialias:quality!=='low',preserveDrawingBuffer:true});
  renderer.setSize(quality==='low'?320:SIZE,quality==='low'?320:SIZE,false);renderer.setClearColor(0,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
  const mixer=new THREE.AnimationMixer(model),actions=new Map<AnimalClip,THREE.AnimationAction>();
  for(const name of asset.clips){
   const clip=gltf.animations.find(c=>normalize(c.name).includes(name));
   if(!clip||!Number.isFinite(clip.duration)||clip.duration<=0)throw Error('ANIMAL_3D_CLIP_'+name);
   const action=mixer.clipAction(clip);action.play();action.setEffectiveWeight(0);actions.set(name,action);
  }
  if(!actions.has('idle'))throw Error('ANIMAL_3D_IDLE');
  let disposed=false;
  const draw=(p:RigPose,time:number)=>{
   if(disposed)return;
   if(renderer!.getContext().isContextLost())throw Error('ANIMAL_3D_CONTEXT');
   const turn=animal3DTurnActivity(time,!p.amount),walk=Math.max(p.stage?.walk??0,turn*.65);
   const windows=p.actionWindows;
   const fly=asset.id==='butterfly'?Math.max(walk,p.flight??0):p.flight??0;
   const weights=animal3DClipWeights([...actions.keys()],{walk,run:actions.has('run')?Math.max(0,((p.inertia?.speed??0)-.65)/.35):0,jump:windows?.jump?.weight??(p.jump??0)/25,fly,call:windows?.call?.weight??p.jaw??0,stretch:p.stretch??0,groom:p.groom??0,sit:p.rest??0});
   for(const [name,action] of actions){
    action.enabled=true;action.setEffectiveWeight(p.amount?(weights[name]??0):name==='idle'?1:0);
    const window=name==='jump'||name==='call'||name==='stretch'||name==='groom'||name==='sit'?windows?.[name]:null;
    action.time=p.amount?animal3DActionTime(time,action.getClip().duration,window):0;
   }
   mixer.update(0);
   pivot.rotation.y=animal3DHeading(time,!p.amount)+(p.stage?.heading??0);
   renderer!.render(scene,camera);
  };
  return {canvas:renderer.domElement,kind:'webgl3d' as const,draw,dispose(){if(disposed)return;disposed=true;mixer.stopAllAction();mixer.uncacheRoot(model);disposeModel(model);renderer!.dispose();renderer!.forceContextLoss();}};
 }catch(e){disposeModel(model);renderer?.dispose();renderer?.forceContextLoss();throw e;}
}
