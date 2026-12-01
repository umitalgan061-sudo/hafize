import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {REALISTIC_IDS} from '../public/typed/realistic-animal-engine.ts';
import {RIGS,RIG_LIFE_SECONDS,rigVertices,rigPose,deformRig,rigIndices} from '../public/typed/realistic-animal-rig.ts';
describe('continuous anatomical animal rig',()=>{
 it('uses the original nine species, single immutable texture and 180 second clock',()=>{
  expect(Object.keys(RIGS)).toEqual([...REALISTIC_IDS]);expect(RIG_LIFE_SECONDS).toBe(180);
  const engine=readFileSync(new URL('../public/typed/realistic-animal-engine.ts',import.meta.url),'utf8');
  expect(engine).toContain('renderer.draw(p)');expect(engine).not.toContain('morphFrame');expect(engine).not.toContain('p.next');
  const renderer=readFileSync(new URL('../public/typed/realistic-animal-renderer.ts',import.meta.url),'utf8');expect(renderer).toContain('ctx.drawImage(img,0,row*SIZE');expect(renderer).toContain('gl.drawElements');
 });
 it('closes every autonomous joint and all mesh vertices exactly at 180 seconds, including derivatives',()=>{
  for(const id of REALISTIC_IDS){
   const mesh=rigVertices(id,24),initial=rigPose(id,0,'normal'),end=rigPose(id,180,'normal');expect(initial).toEqual(end);
   const a=deformRig(mesh,initial),b=deformRig(mesh,end);expect(a).toEqual(b);
   const left=deformRig(mesh,rigPose(id,179.999,'normal')),right=deformRig(mesh,rigPose(id,.001,'normal'));
   let jump=0,velocityError=0;for(let i=0;i<a.length;i++){jump=Math.max(jump,Math.abs(right[i]!-left[i]!));velocityError=Math.max(velocityError,Math.abs(right[i]!+left[i]!-2*a[i]!));}
   expect(jump).toBeLessThan(.1);expect(velocityError).toBeLessThan(.02);
  }
 });
 it('keeps contact points and all triangle orientations stable over the whole cycle',()=>{
  for(const id of REALISTIC_IDS){
   const mesh=rigVertices(id,24),idx=rigIndices(mesh.divisions),base=mesh.vertices;let maximum=0;
   for(let t=0;t<180;t+=1.13){
    const pose=rigPose(id,t,'high',Math.sin(t),.8,.6),out=deformRig(mesh,pose);let min=Infinity;
    for(let k=0;k<idx.length;k+=3){const i=idx[k]!*2,j=idx[k+1]!*2,l=idx[k+2]!*2;min=Math.min(min,(out[j]!-out[i]!)*(out[l+1]!-out[i+1]!)-(out[j+1]!-out[i+1]!)*(out[l]!-out[i]!));}
    expect(min).toBeGreaterThan(0);
    for(let i=0;i<base.length;i++){const v=base[i]!,dx=out[i*2]!-v.x,dy=out[i*2+1]!-v.y;maximum=Math.max(maximum,Math.hypot(dx,dy));if(v.edge===0)expect(Math.hypot(dx,dy)).toBeLessThan(.5);if(v.anchor>.99){const foot=pose.locomotion?.feet[v.contactFoot];if(!foot||Math.hypot(foot.x,foot.y)<.001)expect(Math.hypot(dx,dy)).toBeLessThan(.5);else{expect(Math.abs(dx)).toBeLessThanOrEqual(Math.abs(foot.x)+.5);expect(Math.abs(dy)).toBeLessThanOrEqual(Math.abs(foot.y)+.5);if(foot.contact)expect(Math.abs(dy)).toBeLessThan(.5);}}}
   }
   expect(maximum).toBeGreaterThan(2);
  }
 });
 it('preserves still pose, responds to gaze and varies independently across species',()=>{
  for(const id of REALISTIC_IDS){const mesh=rigVertices(id,32),still=deformRig(mesh,rigPose(id,99,'still',1,1,1));for(let i=0;i<mesh.vertices.length;i++){expect(still[i*2]).toBeCloseTo(mesh.vertices[i]!.x,3);expect(still[i*2+1]).toBeCloseTo(mesh.vertices[i]!.y,3);}
   const p=deformRig(mesh,rigPose(id,22,'normal',-1)),q=deformRig(mesh,rigPose(id,22,'normal',1));expect(p).not.toEqual(q);
  }
  expect(rigPose('tiger',14,'normal').yaw).not.toEqual(rigPose('owl',14,'normal').yaw);
 });
});
