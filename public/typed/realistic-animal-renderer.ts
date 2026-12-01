import {deformRig,rigVertices,rigIndices,type RigPose,type RigMesh} from './realistic-animal-rig.ts';
/** The sole source is the first original pose. No image morphs, sprite swaps,
 * crossfades, or network requests occur during playback. GPU and CPU renderers
 * use the identical skinned mesh and immutable texture coordinates. */
type Renderer={canvas:HTMLCanvasElement;draw(pose:RigPose):void;dispose():void;kind:'webgl'|'software'};
const SIZE=320;
/** The source UVs never change. Reject triangles whose expanded UV box
 * contains no nontransparent texels. The one-pixel border protects bilinear
 * samples at silhouette edges, even during extreme joint deformation. */
export function visibleRigIndices(pixels:Uint8ClampedArray,mesh:RigMesh){
 const n=SIZE+1,sum=new Uint32Array(n*n);
 for(let y=0;y<SIZE;y++){let row=0;for(let x=0;x<SIZE;x++){row+=pixels[(y*SIZE+x)*4+3]!>0?1:0;sum[(y+1)*n+x+1]=sum[y*n+x+1]!+row;}}
 const source=rigIndices(mesh.divisions),result:number[]=[];
 for(let k=0;k<source.length;k+=3){
  const a=mesh.vertices[source[k]!]!,b=mesh.vertices[source[k+1]!]!,c=mesh.vertices[source[k+2]!]!;
  const x0=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x))-1),x1=Math.min(SIZE,Math.ceil(Math.max(a.x,b.x,c.x))+2);
  const y0=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y))-1),y1=Math.min(SIZE,Math.ceil(Math.max(a.y,b.y,c.y))+2);
  if(sum[y1*n+x1]!-sum[y0*n+x1]!-sum[y1*n+x0]!+sum[y0*n+x0]!>0)result.push(source[k]!,source[k+1]!,source[k+2]!);
 }
 return new Uint16Array(result);
}
function textureFor(img:HTMLImageElement,row:number){const c=document.createElement('canvas');c.width=c.height=SIZE;const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('rig-texture');ctx.drawImage(img,0,row*SIZE,SIZE,SIZE,0,0,SIZE,SIZE);return c;}
function gpu(texture:HTMLCanvasElement,mesh:RigMesh):Renderer|null{
 const canvas=document.createElement('canvas');canvas.width=canvas.height=SIZE;
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:true,preserveDrawingBuffer:true,depth:false,stencil:false});
 if(!gl)return null;
 const shaders:WebGLShader[]=[],buffers:WebGLBuffer[]=[];let program:WebGLProgram|null=null,tex:WebGLTexture|null=null;
 const cleanup=()=>{for(const b of buffers)gl.deleteBuffer(b);for(const s of shaders)gl.deleteShader(s);if(program)gl.deleteProgram(program);if(tex)gl.deleteTexture(tex);gl.getExtension('WEBGL_lose_context')?.loseContext();};
 try{
  const shader=(type:number,source:string)=>{const s=gl.createShader(type);if(!s)throw Error('rig-shader');shaders.push(s);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s)??'rig-shader');return s;};
  const vertex=shader(gl.VERTEX_SHADER,'attribute vec2 a_position; attribute vec2 a_uv; varying vec2 v_uv; void main(){gl_Position=vec4(a_position.x/160.0-1.0,1.0-a_position.y/160.0,0.0,1.0);v_uv=a_uv;}');
  const fragment=shader(gl.FRAGMENT_SHADER,'precision mediump float; uniform sampler2D u_texture; varying vec2 v_uv; void main(){gl_FragColor=texture2D(u_texture,v_uv);}');
  program=gl.createProgram();if(!program)throw Error('rig-program');gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('rig-link');gl.useProgram(program);
  const makeBuffer=()=>{const b=gl.createBuffer();if(!b)throw Error('rig-buffer');buffers.push(b);return b;};
  const positions=makeBuffer(),uv=makeBuffer(),index=makeBuffer();
  const coords=new Float32Array(mesh.vertices.length*2),out=new Float32Array(coords.length);for(let i=0;i<mesh.vertices.length;i++){coords[i*2]=mesh.vertices[i]!.x/SIZE;coords[i*2+1]=mesh.vertices[i]!.y/SIZE;}
  gl.bindBuffer(gl.ARRAY_BUFFER,positions);gl.bufferData(gl.ARRAY_BUFFER,out.byteLength,gl.DYNAMIC_DRAW);
  const pa=gl.getAttribLocation(program,'a_position');gl.enableVertexAttribArray(pa);gl.vertexAttribPointer(pa,2,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,uv);gl.bufferData(gl.ARRAY_BUFFER,coords,gl.STATIC_DRAW);const ua=gl.getAttribLocation(program,'a_uv');gl.enableVertexAttribArray(ua);gl.vertexAttribPointer(ua,2,gl.FLOAT,false,0,0);
  const indices=visibleRigIndices(texture.getContext('2d')!.getImageData(0,0,SIZE,SIZE).data,mesh);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
  tex=gl.createTexture();if(!tex)throw Error('rig-gl-texture');gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.uniform1i(gl.getUniformLocation(program,'u_texture'),0);gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);gl.viewport(0,0,SIZE,SIZE);
  return {canvas,kind:'webgl',draw(pose){if(gl.isContextLost())throw Error('rig-context-lost');deformRig(mesh,pose,out);gl.bindBuffer(gl.ARRAY_BUFFER,positions);gl.bufferSubData(gl.ARRAY_BUFFER,0,out);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);},dispose:cleanup};
 }catch{cleanup();return null;}
}
/** Portable inverse affine triangle rasterizer: no per-triangle Canvas clipping
 * seams, no image blending. Source samples are alpha-correct and bilinear. */
function software(texture:HTMLCanvasElement,mesh:RigMesh,quality:string):Renderer{
 const size=quality==='low'?144:192,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
 const ctx=canvas.getContext('2d');const source=texture.getContext('2d');if(!ctx||!source)throw Error('rig-software');
 const pixels=source.getImageData(0,0,SIZE,SIZE).data,frame=ctx.createImageData(size,size),dst=frame.data;
 const indices=visibleRigIndices(pixels,mesh),vertices=mesh.vertices,out=new Float32Array(vertices.length*2),scale=size/SIZE;
 const premul=new Float32Array(pixels.length);for(let k=0;k<pixels.length;k+=4){const a=pixels[k+3]!/255;premul[k]=pixels[k]!*a;premul[k+1]=pixels[k+1]!*a;premul[k+2]=pixels[k+2]!*a;premul[k+3]=a;}
 function texel(x:number,y:number,offset:number){const sx=Math.max(0,Math.min(SIZE-1,x-.5)),sy=Math.max(0,Math.min(SIZE-1,y-.5)),ix=Math.min(SIZE-2,Math.floor(sx)),iy=Math.min(SIZE-2,Math.floor(sy)),u=sx-ix,v=sy-iy;let a=0,r=0,g=0,b=0;
  for(let j=0;j<2;j++)for(let i=0;i<2;i++){const k=((iy+j)*SIZE+ix+i)*4,w=(i?u:1-u)*(j?v:1-v);a+=premul[k+3]!*w;r+=premul[k]!*w;g+=premul[k+1]!*w;b+=premul[k+2]!*w;}
  if(a>.001){dst[offset]=r/a;dst[offset+1]=g/a;dst[offset+2]=b/a;dst[offset+3]=a*255;}
 }
 return {canvas,kind:'software',draw(pose){deformRig(mesh,pose,out);dst.fill(0);
  for(let k=0;k<indices.length;k+=3){const ia=indices[k]!,ib=indices[k+1]!,ic=indices[k+2]!,ax=out[ia*2]!*scale,ay=out[ia*2+1]!*scale,bx=out[ib*2]!*scale,by=out[ib*2+1]!*scale,cx=out[ic*2]!*scale,cy=out[ic*2+1]!*scale;
   const ux=bx-ax,uy=by-ay,vx=cx-ax,vy=cy-ay,det=ux*vy-uy*vx;if(Math.abs(det)<.0001)continue;
   const minX=Math.max(0,Math.floor(Math.min(ax,bx,cx))),maxX=Math.min(size-1,Math.ceil(Math.max(ax,bx,cx))),minY=Math.max(0,Math.floor(Math.min(ay,by,cy))),maxY=Math.min(size-1,Math.ceil(Math.max(ay,by,cy)));
   const a=vertices[ia]!,b=vertices[ib]!,c=vertices[ic]!;
   for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){const dx=x+.5-ax,dy=y+.5-ay,u=(dx*vy-dy*vx)/det,v=(ux*dy-uy*dx)/det,w=1-u-v;if(u<-.00001||v<-.00001||w<-.00001)continue;texel(a.x*w+b.x*u+c.x*v,a.y*w+b.y*u+c.y*v,(y*size+x)*4);}
  }ctx.putImageData(frame,0,0);
 },dispose(){canvas.width=canvas.height=1;}};
}
export function createAnimalRigRenderer(img:HTMLImageElement,row:number,id:string,quality:string,forceSoftware=false){
 const texture=textureFor(img,row),mesh=rigVertices(id,quality==='low'?24:40);
 let renderer=forceSoftware?software(texture,mesh,quality):(gpu(texture,mesh)??software(texture,mesh,quality)),disposed=false;
 return {get canvas(){return renderer.canvas;},get kind(){return renderer.kind;},draw(pose:RigPose){if(disposed)return;try{renderer.draw(pose);}catch(e){if(renderer.kind==='software')throw e;renderer.dispose();renderer=software(texture,mesh,quality);renderer.draw(pose);}},dispose(){if(disposed)return;disposed=true;renderer.dispose();texture.width=texture.height=1;}};
}
