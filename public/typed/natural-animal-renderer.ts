import type {AnimalModel,Part,Vec,Joint,Material,Ring} from './kinetic-animal-models.ts';
export type Quality='low'|'normal'|'high'|'still'|'ultra';
export type Scene='clean'|'premium'|'cinematic';
export type NaturalPose={phase:number;energy:number;attention:number;thought:number;speech:number;pulse:number;motion:number};
type JointTransform=(v:Vec,joint:Joint,pivot:Vec,p:NaturalPose)=>Vec;
const TAU=2*Math.PI;
const kinds=['vulture','tiger','frog','turtle','british_cat','doberman','owl','fox'];
const materials:Material[]=['fur','shell','feather','skin','muzzle','eye','nose'];
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
const normalize=(v:Vec):Vec=>{const n=Math.hypot(...v)||1;return [v[0]/n,v[1]/n,v[2]/n];};
const sub=(a:Vec,b:Vec):Vec=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a:Vec,b:Vec):Vec=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function smoothRing(rings:Ring[],i:number,t:number):Ring{
 const a=rings[Math.max(0,i-1)]!,b=rings[i]!,c=rings[Math.min(rings.length-1,i+1)]!,d=rings[Math.min(rings.length-1,i+2)]!;
 return b.map((v,j)=>{const q=.5*((2*v)+(-a[j]!+c[j]!)*t+(2*a[j]!-5*v+4*c[j]!-d[j]!)*t*t+(-a[j]!+3*v-3*c[j]!+d[j]!)*t*t*t);return j>=3?Math.max(.002,q):j===0?lerp(v,c[j]!,t):q;}) as Ring;
}
/** Smooth, indexed surface with analytic circumferential tangents and central
 * longitudinal tangents. UVs duplicate only the seam, so fur stays continuous. */
export function naturalSurface(part:Part,quality:Quality){
 const n=quality==='low'?16:quality==='ultra'?56:quality==='high'?40:28,subdiv=quality==='low'?1:quality==='ultra'?4:quality==='high'?3:2;
 const rings:Ring[]=[];for(let i=0;i<part.rings.length-1;i++)for(let j=0;j<subdiv;j++)rings.push(smoothRing(part.rings,i,j/subdiv));rings.push(part.rings[part.rings.length-1]!);
 const position=(r:Ring,a:number):Vec=>[r[1]+r[3]*Math.cos(a),r[0],r[2]+r[4]*Math.sin(a)];
 const vertices:number[]=[],indices:number[]=[];
 for(let i=0;i<rings.length;i++)for(let j=0;j<=n;j++){
  const a=j*TAU/n,r=rings[i]!,p=position(r,a),dy=sub(position(rings[Math.min(rings.length-1,i+1)]!,a),position(rings[Math.max(0,i-1)]!,a));
  const da:Vec=[-r[3]*Math.sin(a),0,r[4]*Math.cos(a)];
  const normal=normalize(cross(dy,da));vertices.push(...p,...normal,j/n,i/(rings.length-1));
  if(i<rings.length-1&&j<n){const k=i*(n+1)+j;indices.push(k,k+n+1,k+1,k+1,k+n+1,k+n+2);}
 }
 return {vertices:new Float32Array(vertices),indices:new Uint16Array(indices)};
}
const vertex=String.raw`
attribute vec3 aPosition;attribute vec3 aNormal;attribute vec2 aUV;
uniform mat4 uJoint;uniform vec2 uTurn;uniform vec2 uScale;uniform float uBreath;
varying vec3 vP;varying vec3 vN;varying vec2 vUV;
vec3 turn(vec3 p){float c=cos(uTurn.x),s=sin(uTurn.x);vec3 q=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c);return vec3(q.x,q.y*cos(uTurn.y)-q.z*sin(uTurn.y),q.y*sin(uTurn.y)+q.z*cos(uTurn.y));}
void main(){vec3 p=turn((uJoint*vec4(aPosition,1.)).xyz);vP=aPosition;vN=normalize(turn(mat3(uJoint)*aNormal));vUV=aUV;float w=3.8-p.z;gl_Position=vec4(p.x*uScale.x*(1.+uBreath)*3.8,-(p.y*(1.+uBreath)+uBreath*.6)*uScale.y*3.8,-p.z*.9,w);}
`;
const fragment=String.raw`
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vP;varying vec3 vN;varying vec2 vUV;
uniform float uKind,uMaterial,uLight,uEnergy,uThought,uPhase,uScene;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float stripe(float x,float width){return 1.-smoothstep(width,width+.11,abs(sin(x)));}
void main(){
 vec3 p=vP,n=normalize(vN);float x=abs(p.x),y=p.y,z=p.z;
 float fine=noise(vUV*vec2(145.,31.)),grain=noise(vUV*vec2(61.,113.)),coarse=noise(vUV*vec2(9.,12.));
 float strand=noise(vec2(vUV.x*290.+sin(vUV.y*19.)*.6,vUV.y*38.));
 vec3 base=vec3(.54,.31,.17);float rough=.75;
 if(uKind<.5){base=mix(vec3(.15,.09,.065),vec3(.48,.30,.15),coarse);if(uMaterial>2.5&&uMaterial<3.5)base=vec3(.61,.43,.31);}
 else if(uKind<1.5){base=mix(vec3(.68,.28,.065),vec3(.95,.53,.19),coarse);float stripes=stripe(y*23.+p.x*11.+sin(z*12.)*1.7+coarse*.65,.30);float white=smoothstep(.20,.43,y)*smoothstep(.20,.42,z);base=mix(base,vec3(.83,.72,.58),white*.85);base=mix(base,vec3(.065,.045,.034),stripes*(1.-white*.65));}
 else if(uKind<2.5){base=mix(vec3(.46,.16,.045),vec3(.92,.56,.16),coarse);base*=mix(.65,1.15,grain);rough=.32;}
 else if(uKind<3.5){base=mix(vec3(.24,.17,.065),vec3(.68,.45,.16),coarse);if(uMaterial> .5&&uMaterial<1.5){vec2 q=p.xy*5.2;vec2 cell=fract(q+vec2(floor(q.y)*.5,0.))-.5;float edge=max(abs(cell.x),abs(cell.y)*.85+abs(cell.x)*.5);base*=mix(1.15,.35,smoothstep(.38,.48,edge));rough=.47;}}
 else if(uKind<4.5){base=mix(vec3(.38,.37,.34),vec3(.68,.66,.61),coarse);}
 else if(uKind<5.5){float tan=max((1.-smoothstep(.10,.19,abs(y+.30)))*smoothstep(.10,.18,x),smoothstep(.06,.30,y)*smoothstep(.31,.50,z));base=mix(vec3(.075,.065,.059),vec3(.64,.29,.10),tan);rough=.52;}
 else if(uKind<6.5){base=mix(vec3(.24,.15,.085),vec3(.70,.53,.30),coarse);base*=mix(.65,1.15,grain);}
 else{base=mix(vec3(.59,.23,.065),vec3(.92,.46,.13),coarse);base=mix(base,vec3(.80,.71,.58),smoothstep(.01,.35,y)*smoothstep(.19,.40,z));}
 if(uMaterial>3.5&&uMaterial<4.5)base=mix(base,vec3(.78,.65,.49),uKind>4.5&&uKind<5.5?.18:.60);
 if(uMaterial>4.5&&uMaterial<5.5){base=mix(vec3(.25,.10,.025),vec3(.91,.62,.20),noise(vUV*vec2(75.,5.)));if(uKind>3.5&&uKind<4.5)base=mix(base,vec3(.45,.56,.33),.34);rough=.12;}
 if(uMaterial>5.5){base=vec3(.045,.026,.018);rough=.19;}
 if(uMaterial<.5||(uMaterial>1.5&&uMaterial<2.5)||(uMaterial>3.5&&uMaterial<4.5)){float fur=noise(vec2(vUV.x*210.+sin(vUV.y*20.)*.5,vUV.y*22.));base*=.68+.26*fur+.19*strand+.08*fine;rough=.72;}
 if(uMaterial>2.5&&uMaterial<3.5){base*=.77+.4*grain;rough=.37;}
 vec3 key=normalize(vec3(-.48,-.65,.74)),fill=normalize(vec3(.64,-.17,.52)),view=vec3(0.,0.,1.);
 float cinematic=step(1.5,uScene),premium=step(.5,uScene);
 float diffuse=max(0.,dot(n,key)),bounce=max(0.,dot(n,fill));
 float rim=pow(1.-max(0.,n.z),2.4);
 float spec=pow(max(0.,dot(n,normalize(key+view))),mix(72.,8.,rough))*(1.-rough)*.75;
 float occlusion=mix(.79,1.,smoothstep(-.15,.55,n.z));
 vec3 lit=base*(.38+diffuse*(.74+.13*cinematic)+bounce*.23+uLight*.20)*occlusion+vec3(1.,.78,.53)*spec;
 lit+=vec3(.86,.34,.075)*rim*(.055+premium*.10+cinematic*.12+.08*uEnergy);
 lit+=vec3(.25,.42,.55)*pow(max(0.,dot(n,fill)),3.)*.08;
 if(uMaterial>4.5&&uMaterial<5.5)lit+=vec3(1.,.92,.78)*pow(max(0.,dot(n,normalize(key+view))),90.)*.9;
 gl_FragColor=vec4(clamp(lit,0.,1.),1.);
}
`;
type BufferPart={part:Part;v:WebGLBuffer;i:WebGLBuffer;count:number;mode:number};
export function createNaturalRenderer(canvas:HTMLCanvasElement,id:string,model:AnimalModel,quality:Quality){
 let gl:WebGLRenderingContext|null=null;
 try{gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true,powerPreference:'low-power',premultipliedAlpha:false});}catch{}
 if(!gl||typeof gl.createShader!=='function')return null;
 const g=gl,program=g.createProgram();if(!program)return null;
 const shaders:WebGLShader[]=[];let buffers:BufferPart[]=[];
 function release(){for(const b of buffers){g.deleteBuffer(b.v);g.deleteBuffer(b.i);}buffers=[];for(const s of shaders)g.deleteShader(s);g.deleteProgram(program);}
 try{
  for(const [type,source] of [[g.VERTEX_SHADER,vertex],[g.FRAGMENT_SHADER,fragment]] as const){const s=g.createShader(type);if(!s)throw Error();shaders.push(s);g.shaderSource(s,source);g.compileShader(s);if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw Error('ANIMAL_SHADER');g.attachShader(program,s);}
  g.linkProgram(program);if(!g.getProgramParameter(program,g.LINK_STATUS))throw Error('ANIMAL_LINK');
  const attrs=['aPosition','aNormal','aUV'].map(n=>g.getAttribLocation(program,n));
  const u=Object.fromEntries(['uJoint','uTurn','uScale','uBreath','uKind','uMaterial','uLight','uEnergy','uThought','uPhase','uScene'].map(n=>[n,g.getUniformLocation(program,n)]));
  function rebuild(q:Quality){for(const b of buffers){g.deleteBuffer(b.v);g.deleteBuffer(b.i);}buffers=[];for(const part of model.parts){const data=naturalSurface(part,q),v=g.createBuffer(),i=g.createBuffer();if(!v||!i){if(v)g.deleteBuffer(v);if(i)g.deleteBuffer(i);throw Error('ANIMAL_BUFFER');}buffers.push({part,v,i,count:data.indices.length,mode:g.TRIANGLES});g.bindBuffer(g.ARRAY_BUFFER,v);g.bufferData(g.ARRAY_BUFFER,data.vertices,g.STATIC_DRAW);g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,i);g.bufferData(g.ELEMENT_ARRAY_BUFFER,data.indices,g.STATIC_DRAW);}
   for(const detail of model.details.filter(d=>d.kind==='whisker')){
    const part:Part={rings:[],joint:detail.joint,pivot:detail.pivot,material:'muzzle',segments:0};
    const data=new Float32Array(detail.points.flatMap((p,j)=>[...p,0,-.2,.98,j/Math.max(1,detail.points.length-1),.5]));
    const ix=new Uint16Array(detail.points.slice(1).flatMap((_,j)=>[j,j+1]));
    const v=g.createBuffer(),i=g.createBuffer();if(!v||!i){if(v)g.deleteBuffer(v);if(i)g.deleteBuffer(i);throw Error('ANIMAL_DETAIL_BUFFER');}
    buffers.push({part,v,i,count:ix.length,mode:g.LINES});g.bindBuffer(g.ARRAY_BUFFER,v);g.bufferData(g.ARRAY_BUFFER,data,g.STATIC_DRAW);g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,i);g.bufferData(g.ELEMENT_ARRAY_BUFFER,ix,g.STATIC_DRAW);
   }
  }
  rebuild(quality);
  return {rebuild,dispose:release,draw(w:number,h:number,p:NaturalPose,light:boolean,transform:JointTransform,scene:Scene='premium'){
   if(g.isContextLost())return false;
   g.viewport(0,0,canvas.width,canvas.height);g.clearColor(0,0,0,0);g.clearDepth(1);g.enable(g.DEPTH_TEST);g.depthFunc(g.LEQUAL);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);g.useProgram(program);
   const scale=Math.min(w/(model.frameWidth??2.65),h/2.12);
   g.uniform2f(u.uScale!,2*scale/w,2*scale/h);g.uniform2f(u.uTurn!,Math.sin(p.phase*.64)*model.turn*p.motion,Math.sin(p.phase*.49)*.065*p.motion);
   g.uniform1f(u.uBreath!,Math.sin(p.phase*1.8)*model.breath*.018*p.motion);g.uniform1f(u.uKind!,kinds.indexOf(id));g.uniform1f(u.uLight!,light?1:0);g.uniform1f(u.uEnergy!,p.energy);g.uniform1f(u.uThought!,p.thought);g.uniform1f(u.uPhase!,p.phase);g.uniform1f(u.uScene!,scene==='clean'?0:scene==='cinematic'?2:1);
   for(const b of buffers){const part=b.part,t=(v:Vec)=>transform(v,part.joint,part.pivot,p),o=t([0,0,0]),x=sub(t([1,0,0]),o),y=sub(t([0,1,0]),o),z=sub(t([0,0,1]),o);
    g.uniformMatrix4fv(u.uJoint!,false,new Float32Array([...x,0,...y,0,...z,0,...o,1]));g.uniform1f(u.uMaterial!,materials.indexOf(part.material));
    g.bindBuffer(g.ARRAY_BUFFER,b.v);for(let i=0;i<3;i++){const loc=attrs[i]!;if(loc<0)continue;g.enableVertexAttribArray(loc);g.vertexAttribPointer(loc,i===2?2:3,g.FLOAT,false,32,i===0?0:i===1?12:24);}g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,b.i);g.drawElements(b.mode,b.count,g.UNSIGNED_SHORT,0);
   }
   return g.getError()===g.NO_ERROR;
  }};
 }catch{release();return null;}
}
