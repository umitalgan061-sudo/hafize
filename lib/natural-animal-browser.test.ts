import {it,expect} from 'vitest';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import {execFileSync} from 'node:child_process';
const chrome=['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!chrome)('compiles real WebGL shaders and draws every animal in headless Chromium',()=>{
 const folder=mkdtempSync(join(tmpdir(),'hafize-natural-browser-'));
 try{
  const source=(path:string)=>stripTypeScriptTypes(readFileSync(new URL(path,import.meta.url),'utf8'),{mode:'transform'}).replace(/^export /gm,'');
  const code=source('../public/typed/kinetic-animal-models.ts')+'\n'+source('../public/typed/natural-animal-renderer.ts')+'\n'+
  "const results=[];try{for(const [id,model] of Object.entries(fullBodyModels)){const c=document.createElement('canvas');c.width=240;c.height=188;document.body.append(c);const renderer=createNaturalRenderer(c,id,model,'normal');if(!renderer)throw Error('shader compilation failed '+id);const pose={phase:.7,energy:.5,attention:.5,thought:0,speech:0,pulse:0,motion:1};if(!renderer.draw(240,188,pose,false,v=>v,'cinematic'))throw Error('draw failed '+id);const gl=c.getContext('webgl'),pixels=new Uint8Array(240*188*4);gl.readPixels(0,0,240,188,gl.RGBA,gl.UNSIGNED_BYTE,pixels);let visible=0,border=0;const colors=new Set();for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>100){visible++;const x=(i/4)%240,y=Math.floor(i/960);if(x<2||x>=238||y<2||y>=186)border++;colors.add([pixels[i],pixels[i+1],pixels[i+2]].join(','));}if(visible<1200||colors.size<50||border>8)throw Error('insufficient visible surface '+id+':'+visible+':'+colors.size);results.push(id+':'+visible+':'+colors.size);renderer.dispose();c.remove();}document.body.textContent='NATURAL_BROWSER_OK '+results.join(' ');}catch(e){document.body.textContent='NATURAL_BROWSER_FAILED '+e.message;}";
  const html=join(folder,'test.html');writeFileSync(html,'<!doctype html><html><body><script>'+code.replace(/<\/script/gi,'<\\/script')+'</script></body></html>');
  const out=execFileSync(chrome!,['--headless','--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--user-data-dir='+join(folder,'profile'),'--dump-dom',pathToFileURL(html).href],{encoding:'utf8',timeout:25000,stdio:['ignore','pipe','ignore']});
  const result=out.match(/<body>\s*(NATURAL_BROWSER_(?:OK|FAILED)[^<]*)<\/body>/)?.[1]||'NATURAL_BROWSER_NO_RESULT';
  console.log(result);
  expect(result).toContain('NATURAL_BROWSER_OK');
  for(const name of ['vulture','tiger','frog','turtle','british_cat','doberman','owl','fox'])expect(result).toContain(name+':');
 }finally{rmSync(folder,{recursive:true,force:true});}
},35000);
