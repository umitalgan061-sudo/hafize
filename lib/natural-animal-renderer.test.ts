import {describe,it,expect,vi} from 'vitest';
import {naturalSurface,createNaturalRenderer} from '../public/typed/natural-animal-renderer.ts';
import {models,fullBodyModels,type Part} from '../public/typed/kinetic-animal-models.ts';
import {initialPose,articulate} from '../public/typed/kinetic-animal-engine.ts';
describe('natural animal surfaces',()=>{
 it('generates smooth outward normals, finite UVs and valid triangle indices for every species',()=>{
  for(const model of Object.values(models))for(const part of model.parts){
   const m=naturalSurface(part,'normal');
   expect(m.vertices.length%8).toBe(0);expect(m.indices.length%3).toBe(0);
   expect(m.indices.every(i=>i<m.vertices.length/8)).toBe(true);
   for(let i=0;i<m.vertices.length;i+=8){
    expect(m.vertices.subarray(i,i+8).every(Number.isFinite)).toBe(true);
    const n=Math.hypot(...m.vertices.subarray(i+3,i+6));
    expect(n).toBeCloseTo(1,4);
   }
   expect(naturalSurface(part,'high').indices.length).toBeGreaterThan(m.indices.length);
  }
 });
 it('orients a cylinder normal outward and closes its UV seam',()=>{
  const p:Part={rings:[[-1,0,0,1,1],[1,0,0,1,1]],joint:'body',pivot:[0,0,0],material:'fur',segments:18};
  const s=naturalSurface(p,'low');
  expect(s.vertices[3]).toBeCloseTo(1);expect(s.vertices[4]).toBeCloseTo(0);expect(s.vertices[5]).toBeCloseTo(0);
  expect(s.vertices[16*8]).toBeCloseTo(s.vertices[0]!);expect(s.vertices[16*8+7]).toBe(0);expect(s.vertices[16*8+6]).toBe(1);
 });
 it('renders all eight species with indexed GPU buffers, and releases resources',()=>{
  const shaderSource=vi.fn(),drawElements=vi.fn(),deleteBuffer=vi.fn(),deleteProgram=vi.fn();
  const gl={VERTEX_SHADER:1,FRAGMENT_SHADER:2,COMPILE_STATUS:3,LINK_STATUS:4,ARRAY_BUFFER:5,ELEMENT_ARRAY_BUFFER:6,STATIC_DRAW:7,DEPTH_TEST:8,LEQUAL:9,COLOR_BUFFER_BIT:16,DEPTH_BUFFER_BIT:32,FLOAT:10,TRIANGLES:11,LINES:12,UNSIGNED_SHORT:13,NO_ERROR:0,createProgram:()=>({}),createShader:()=>({}),shaderSource,compileShader:vi.fn(),getShaderParameter:()=>true,attachShader:vi.fn(),linkProgram:vi.fn(),getProgramParameter:()=>true,getAttribLocation:()=>0,getUniformLocation:()=>({}),createBuffer:()=>({}),bindBuffer:vi.fn(),bufferData:vi.fn(),deleteBuffer,deleteShader:vi.fn(),deleteProgram,viewport:vi.fn(),clearColor:vi.fn(),clearDepth:vi.fn(),enable:vi.fn(),depthFunc:vi.fn(),clear:vi.fn(),useProgram:vi.fn(),uniform2f:vi.fn(),uniform1f:vi.fn(),uniformMatrix4fv:vi.fn(),enableVertexAttribArray:vi.fn(),vertexAttribPointer:vi.fn(),drawElements,isContextLost:()=>false,getError:()=>0};
  const canvas={width:240,height:188,getContext:()=>gl} as unknown as HTMLCanvasElement;
  for(const [id,model] of Object.entries(models)){
   const renderer=createNaturalRenderer(canvas,id,model,'normal');expect(renderer).not.toBeNull();
   expect(renderer!.draw(240,188,initialPose(),false,articulate)).toBe(true);
   renderer!.rebuild('low');renderer!.dispose();
  }
  expect(drawElements.mock.calls.length).toBeGreaterThan(80);
  expect(shaderSource.mock.calls.flat().some(v=>typeof v==='string'&&v.includes('vN=normalize'))).toBe(true);
  expect(deleteProgram).toHaveBeenCalledTimes(8);expect(deleteBuffer.mock.calls.length).toBeGreaterThan(160);
 });
 it('returns a fallback on absent WebGL or failed shader compilation',()=>{
  const model=models.tiger!;
  expect(createNaturalRenderer({getContext:()=>null} as unknown as HTMLCanvasElement,'tiger',model,'normal')).toBeNull();
  const release=vi.fn();const gl={createShader:()=>({}),createProgram:()=>({}),shaderSource:vi.fn(),compileShader:vi.fn(),getShaderParameter:()=>false,deleteShader:vi.fn(),deleteProgram:release};
  expect(createNaturalRenderer({getContext:()=>gl} as unknown as HTMLCanvasElement,'tiger',model,'normal')).toBeNull();expect(release).toHaveBeenCalled();
 });
});

it('builds real full-body quadrupeds, bird feet and bounded ultra mesh buffers',()=>{for(const id of ['tiger','british_cat','doberman','fox']){const model=fullBodyModels[id]!;for(const joint of ['chest','legL','legR','rearL','rearR','tail'])expect(model.parts.some(p=>p.joint===joint)).toBe(true);expect(model.parts.length).toBeGreaterThan(models[id]!.parts.length);expect(model.frameWidth).toBe(3.2);}for(const id of ['owl','vulture'])for(const joint of ['wingL','wingR','legL','legR'])expect(fullBodyModels[id]!.parts.some(p=>p.joint===joint)).toBe(true);for(const model of Object.values(fullBodyModels))for(const part of model.parts){const mesh=naturalSurface(part,'ultra');expect(mesh.vertices.length/8).toBeLessThan(65536);expect(mesh.indices.every(i=>i<mesh.vertices.length/8)).toBe(true);expect(mesh.vertices.every(Number.isFinite)).toBe(true);}});
