import {it,expect} from 'vitest';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import {execFileSync} from 'node:child_process';
const chrome=['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!chrome)('draws all luminous animals in real Chromium, with clipped nodes and animated pixel differences',()=>{
 const folder=mkdtempSync(join(tmpdir(),'hafize-luminous-browser-'));
 try{
  const source=(path:string)=>stripTypeScriptTypes(readFileSync(new URL(path,import.meta.url),'utf8'),{mode:'transform'}).replace(/^import .*$/gm,'').replace(/^export /gm,'');
  const code=source('../public/typed/luminous-animal-atlas.ts')+'\n'+source('../public/typed/luminous-animal-engine.ts')+'\n'+
  "const results=[];try{for(const id of Object.keys(atlas)){const c=document.createElement('canvas');c.width=320;c.height=240;const ctx=c.getContext('2d');const data=compileLightAtlas(ctx,id,'high');if(!data)throw Error('atlas '+id);let nodes=0,depth=0,curves=0,features=0,eyes=0;for(const s of data.surfaces){nodes+=s.dots.length;curves+=s.rings.length+s.veins.length;features+=s.fine.length;eyes+=s.eyes.length;for(const d of s.dots)depth=Math.max(depth,Math.abs(d.z-s.depth));for(const d of s.dots)if(!ctx.isPointInPath(s.outline,d.x,d.y))throw Error('escaped node '+id);}if(depth<3||curves<25||features<6||eyes<1)throw Error('missing 3D surface '+id+':'+depth+':'+curves+':'+features+':'+eyes);if(nodes<150||nodes>4000)throw Error('density '+id+':'+nodes);const pose=lightPose();drawLightAtlas(ctx,320,240,1,data,pose,false,'full','premium');const a=ctx.getImageData(0,0,320,240).data;let visible=0,border=0;const colors=new Set();for(let i=0;i<a.length;i+=4){if(a[i+3]>100){visible++;const x=(i/4)%320,y=Math.floor(i/1280);if(x<2||x>317||y<2||y>237)border++;colors.add([a[i],a[i+1],a[i+2]].join(','));}}let p=pose;for(let k=0;k<90;k++)p=advanceLight(p,'speaking',1/60,1,'high',data.model.tempo);drawLightAtlas(ctx,320,240,1,data,p,false,'full','premium');const b=ctx.getImageData(0,0,320,240).data;let delta=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])+Math.abs(a[i+3]-b[i+3])>35)delta++;drawLightAtlas(ctx,320,240,1,data,p,true,'close','cinematic');const light=ctx.getImageData(0,0,320,240).data;if(visible<2400||colors.size<80||border>20||delta<250||!light.some(v=>v>100))throw Error('quality '+id+':'+visible+':'+colors.size+':'+border+':'+delta);results.push(id+':'+nodes+':'+visible+':'+delta+':depth='+depth.toFixed(1)+':curves='+curves+':details='+features);}document.body.textContent='LUMINOUS_BROWSER_OK '+results.join(' ');}catch(e){document.body.textContent='LUMINOUS_BROWSER_FAILED '+e.message;}";
  const html=join(folder,'test.html');writeFileSync(html,'<!doctype html><html><body><script>'+code.replace(/<\/script/gi,'<\\/script')+'</script></body></html>');
  const out=execFileSync(chrome!,['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--user-data-dir='+join(folder,'profile'),'--dump-dom',pathToFileURL(html).href],{encoding:'utf8',timeout:25000,stdio:['ignore','pipe','ignore']});
  const result=out.match(/<body>\s*(LUMINOUS_BROWSER_(?:OK|FAILED)[^<]*)<\/body>/)?.[1]||'LUMINOUS_BROWSER_NO_RESULT';console.log(result);expect(result).toContain('LUMINOUS_BROWSER_OK');
  for(const id of ['vulture','tiger','frog','turtle','british_cat','doberman','owl','fox'])expect(result).toContain(id+':');
 }finally{rmSync(folder,{recursive:true,force:true});}
},35000);
