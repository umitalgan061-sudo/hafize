/** Structural preflight only. Visual fidelity and animation quality require
 * separate human/browser review before any asset replaces the live avatar. */
const MAX_BYTES=15*1024*1024;
const JSON_CHUNK=0x4e4f534a,BIN_CHUNK=0x004e4942;
type Obj=Record<string,unknown>;
const object=(v:unknown):Obj=>v&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const list=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const index=(v:unknown,n:number)=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<n;
export function inspectAnimalGlb(bytes:Uint8Array,requiredClips:readonly string[]=['idle','walk']){
 const fail=(reason:string)=>({accepted:false,reason,clips:[] as string[],joints:0,meshes:0});
 if(bytes.length<20||bytes.length>MAX_BYTES)return fail('SIZE');
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(d.getUint32(0,true)!==0x46546c67||d.getUint32(4,true)!==2||d.getUint32(8,true)!==bytes.length)return fail('HEADER');
 let p=12,json:Obj|null=null,bin=-1;
 while(p<bytes.length){
  if(p+8>bytes.length)return fail('CHUNK');
  const n=d.getUint32(p,true),kind=d.getUint32(p+4,true);p+=8;
  if(n%4||p+n>bytes.length)return fail('CHUNK');
  if(kind===JSON_CHUNK&&!json&&p===20){
   try{json=object(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(p,p+n))));}catch{return fail('JSON');}
  }else if(kind===BIN_CHUNK&&json&&bin<0){bin=n;}else return fail('CHUNK_ORDER');
  p+=n;
 }
 if(!json||object(json.asset).version!=='2.0'||bin<0)return fail('ASSET');
 const buffers=list(json.buffers),images=list(json.images),views=list(json.bufferViews),accessors=list(json.accessors),nodes=list(json.nodes),skins=list(json.skins),meshes=list(json.meshes),animations=list(json.animations);
 const buffer=object(buffers[0]);
 if(buffers.length!==1||'uri' in buffer||typeof buffer.byteLength!=='number'||!Number.isInteger(buffer.byteLength)||buffer.byteLength<1||buffer.byteLength>bin||bin-buffer.byteLength>3)return fail('BUFFER');
 if(images.some(i=>'uri' in object(i)||!index(object(i).bufferView,views.length)))return fail('EXTERNAL_IMAGE');
 if(!views.length||views.some(v=>{const a=object(v),off=a.byteOffset??0,len=a.byteLength;return a.buffer!==0||typeof off!=='number'||!Number.isInteger(off)||off<0||typeof len!=='number'||!Number.isInteger(len)||len<1||off+len>(buffer.byteLength as number);} ))return fail('BUFFER_VIEW');
 if(!images.length||!meshes.length||!nodes.length||!skins.length||!animations.length||!accessors.length)return fail('MISSING_RIG_OR_TEXTURE');
 const jointSet=new Set<unknown>();
 for(const item of skins){
  const skin=object(item),joints=list(skin.joints);
  if(joints.length<2||joints.some(j=>!index(j,nodes.length))||new Set(joints).size!==joints.length)return fail('JOINTS');
  for(const j of joints)jointSet.add(j);
 }
 const skinned=nodes.some(n=>{const node=object(n);if(!index(node.skin,skins.length)||!index(node.mesh,meshes.length))return false;return list(object(meshes[node.mesh as number]).primitives).some(p=>{const a=object(object(p).attributes);return index(a.POSITION,accessors.length)&&index(a.JOINTS_0,accessors.length)&&index(a.WEIGHTS_0,accessors.length);});});
 if(!skinned)return fail('SKINNED_MESH');
 const clips:string[]=[];
 for(const item of animations){
  const animation=object(item),samplers=list(animation.samplers),channels=list(animation.channels);
  if(typeof animation.name!=='string'||!animation.name.trim()||!samplers.length||!channels.length)continue;
  if(!samplers.every(s=>index(object(s).input,accessors.length)&&index(object(s).output,accessors.length)))continue;
  if(!channels.every(c=>{const ch=object(c),target=object(ch.target);return index(ch.sampler,samplers.length)&&index(target.node,nodes.length)&&['translation','rotation','scale','weights'].includes(String(target.path));}))continue;
  if(channels.some(c=>jointSet.has(object(object(c).target).node)))clips.push(animation.name);
 }
 const normalized=clips.map(c=>c.toLowerCase().replace(/[^a-z0-9]+/g,' '));
 if(requiredClips.some(c=>!normalized.some(n=>n.split(' ').includes(c.toLowerCase()))))return fail('REQUIRED_CLIPS');
 return {accepted:true,reason:'STRUCTURAL_PREFLIGHT_ONLY',clips,joints:jointSet.size,meshes:meshes.length};
}
