import {describe,it,expect} from 'vitest';
import {inspectAnimalGlb} from './animal-glb-admission.ts';
function model(){return {asset:{version:'2.0'},buffers:[{byteLength:16}],bufferViews:[{buffer:0,byteLength:16}],images:[{bufferView:0,mimeType:'image/png'}],accessors:[{bufferView:0},{bufferView:0},{bufferView:0}],nodes:[{mesh:0,skin:0},{},{ }],skins:[{joints:[1,2]}],meshes:[{primitives:[{attributes:{POSITION:0,JOINTS_0:1,WEIGHTS_0:2}}]}],animations:['Idle','Walk','Sit'].map(name=>({name,samplers:[{input:0,output:1}],channels:[{sampler:0,target:{node:1,path:'rotation'}}]}))};}
function glb(json:unknown){
 const raw=new TextEncoder().encode(JSON.stringify(json)),n=Math.ceil(raw.length/4)*4;
 const bytes=new Uint8Array(20+n+8+16),d=new DataView(bytes.buffer);
 d.setUint32(0,0x46546c67,true);d.setUint32(4,2,true);d.setUint32(8,bytes.length,true);
 d.setUint32(12,n,true);d.setUint32(16,0x4e4f534a,true);bytes.fill(32,20,20+n);bytes.set(raw,20);
 d.setUint32(20+n,16,true);d.setUint32(24+n,0x004e4942,true);return bytes;
}
describe('animal GLB structural preflight',()=>{
 it('accepts a structurally self-contained synthetic rig and named joint tracks',()=>{
  expect(inspectAnimalGlb(glb(model()))).toEqual({accepted:true,reason:'STRUCTURAL_PREFLIGHT_ONLY',clips:['Idle','Walk','Sit'],joints:2,meshes:1});
 });
 it('rejects static files, externally hosted textures and invalid joint references',()=>{
  const m=model();
  expect(inspectAnimalGlb(glb({...m,skins:[]})).accepted).toBe(false);
  expect(inspectAnimalGlb(glb({...m,images:[{uri:'https://example.invalid/image.png'}]})).reason).toBe('EXTERNAL_IMAGE');
  expect(inspectAnimalGlb(glb({...m,skins:[{joints:[1,99]}]})).reason).toBe('JOINTS');
  expect(inspectAnimalGlb(glb({...m,bufferViews:[{buffer:0,byteLength:17}]})).reason).toBe('BUFFER_VIEW');
  expect(inspectAnimalGlb(glb(m),['idle','fly']).reason).toBe('REQUIRED_CLIPS');
 });
 it('rejects corrupt lengths and non-joint animation',()=>{
  const bytes=glb(model());expect(inspectAnimalGlb(bytes.subarray(0,bytes.length-1)).reason).toBe('HEADER');
  const m=model();for(const a of m.animations)a.channels[0]!.target.node=0;
  expect(inspectAnimalGlb(glb(m)).reason).toBe('REQUIRED_CLIPS');
 });
});
