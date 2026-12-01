import {describe,it,expect} from 'vitest';
import {visibleRigIndices} from './realistic-animal-renderer.ts';
import {rigVertices,rigIndices} from './realistic-animal-rig.ts';
describe('immutable texture culling',()=>{
 it('skips empty textures and keeps all triangles for opaque textures',()=>{
  const mesh=rigVertices('tiger',24),pixels=new Uint8ClampedArray(320*320*4);
  expect(visibleRigIndices(pixels,mesh).length).toBe(0);
  pixels.fill(255);expect(visibleRigIndices(pixels,mesh)).toEqual(rigIndices(mesh.divisions));
 });
 it('retains both sides of a grid edge including faint alpha and bilinear sample border',()=>{
  const mesh=rigVertices('owl',40),pixels=new Uint8ClampedArray(320*320*4);
  pixels[(160*320+160)*4+3]=1;
  const result=visibleRigIndices(pixels,mesh);
  expect(result.length).toBeGreaterThan(0);
  expect(result.length).toBeLessThan(rigIndices(mesh.divisions).length);
  const cells=new Set<number>();
  for(const index of result)cells.add(Math.floor(index/41));
  expect(cells.has(19)).toBe(true);expect(cells.has(21)).toBe(true);
 });
});
