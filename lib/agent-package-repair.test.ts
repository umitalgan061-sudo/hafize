import {it,expect,vi} from 'vitest';
import {repairPackageVersions,packageVersionRepairRequested,isPackageManifest} from './agent-package-repair.ts';
const name='@mediapipe/selfie_segmentation';
function registry(versions:Record<string,string[]>){
 return vi.fn(async(input:URL|RequestInfo,init?:RequestInit)=>{
  const url=new URL(String(input));
  expect(url.origin).toBe('https://registry.npmjs.org');expect(init?.method).toBe('GET');expect(init?.redirect).toBe('error');
  const name=decodeURIComponent(url.pathname.slice(1));const values=versions[name];
  return values?Response.json({name,versions:Object.fromEntries(values.map(version=>[version,{name,version}]))}):new Response(null,{status:404});
 });
}
it('repairs nonexistent MediaPipe version deterministically, preserves scripts and other dependency ranges',async()=>{
 const manifest={name:'game',scripts:{build:'vite build'},dependencies:{[name]:'^0.1.1675466862',three:'^0.165.0'}};
 const fetchImpl=registry({[name]:['0.1.1675465747','0.2.0'],three:['0.165.0','0.166.0']});
 const result=await repairPackageVersions(JSON.stringify(manifest),{fetchImpl});
 expect(result.status).toBe('repaired');expect(result.checked).toBe(2);
 expect(result.changes).toEqual([{name,from:'^0.1.1675466862',to:'0.1.1675465747'}]);
 expect(JSON.parse(result.content!)).toEqual({...manifest,dependencies:{...manifest.dependencies,[name]:'0.1.1675465747'}});
});
it('does not upgrade already-valid dependency ranges or cross compatibility lines',async()=>{
 const fetchImpl=registry({a:['1.2.3','1.3.0','2.0.0'],b:['0.2.0']});
 expect(await repairPackageVersions('{"dependencies":{"a":"^1.2.3"}}',{fetchImpl})).toMatchObject({status:'unchanged',content:null});
 expect(await repairPackageVersions('{"dependencies":{"b":"^0.1.1"}}',{fetchImpl})).toMatchObject({status:'blocked',content:null,failures:[{name:'b',reason:'no_compatible_release'}]});
});
it('blocks nonregistry and unsupported ranges, partial results, malformed names and unavailable metadata',async()=>{
 const fetchImpl=registry({a:['1.2.3']});
 expect(await repairPackageVersions('{"dependencies":{"a":"^1.2.99","b":"git+https://example.com/repo"}}',{fetchImpl})).toMatchObject({status:'blocked',content:null});
 expect(await repairPackageVersions('{"dependencies":{"b":"1.2.3"}}',{fetchImpl})).toMatchObject({status:'blocked',content:null});
 expect(await repairPackageVersions('{"dependencies":{"../x":"1.2.3"}}',{fetchImpl})).toMatchObject({status:'blocked',content:null});
 expect(await repairPackageVersions('{"dependencies":{"a":"1.2.3"}}',{fetchImpl:async()=>Response.json({name:'different',versions:{}})})).toMatchObject({status:'blocked',content:null});
});
it('recognizes explicit Turkish version repair but not unrelated manifest edits',()=>{
 expect(packageVersionRepairRequested('MediaPipe bağımlılıklarının yayımlanmış sürümlerini doğrula. ETARGET hatasını gider.')).toBe(true);
 expect(packageVersionRepairRequested('package.json scripts alanını değiştir')).toBe(false);
 expect(isPackageManifest('game/package.json')).toBe(true);expect(isPackageManifest('game/package-lock.json')).toBe(false);
});
