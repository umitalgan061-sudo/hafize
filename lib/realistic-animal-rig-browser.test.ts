import {it,expect} from 'vitest';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';
const chrome=['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!chrome)('animates all nine original textures continuously in Chromium, including software fallback and exact 180s restart',()=>{
 const folder=mkdtempSync(join(tmpdir(),'hafize-animal-rig-'));
 try{
  const src=(p:string)=>stripTypeScriptTypes(readFileSync(new URL(p,import.meta.url),'utf8'),{mode:'transform'}).replace(/^import .*$/gm,'').replace(/^export /gm,'');
  const source='const {speciesProfile,speciesMotion,stageMotion,plantedFoot,stageDynamics,stageLayout}=(()=>{'+src('../public/typed/realistic-animal-locomotion.ts')+'\nreturn {speciesProfile,speciesMotion,stageMotion,plantedFoot,stageDynamics,stageLayout};})();\n'+src('../public/typed/realistic-animal-rig.ts')+'\n'+src('../public/typed/realistic-animal-renderer.ts');
  const images=[0,1,2].map(i=>'data:image/webp;base64,'+readFileSync(new URL('../public/avatars/realistic-v1/pack-'+i+'.webp',import.meta.url)).toString('base64'));
  const script=source+`\nwindow.addEventListener('load',()=>{try{
   const ids=Object.keys(RIGS),imgs=[...document.querySelectorAll('img')],c=document.createElement('canvas');c.width=c.height=192;const ctx=c.getContext('2d',{willReadFrequently:true});
   const capture=(r,p)=>{r.draw(p);ctx.clearRect(0,0,192,192);ctx.drawImage(r.canvas,0,0,192,192);return ctx.getImageData(0,0,192,192).data;};
   const delta=(a,b)=>{let d=0;for(let k=0;k<a.length;k++){d+=Math.abs(a[k]-b[k]);}return d/a.length;};
   let total=0,hardware=0,softwareCount=0;
   for(let i=0;i<ids.length;i++){const id=ids[i],img=imgs[Math.floor(i/3)],row=i%3;
    const tex=textureFor(img,row),mesh=rigVertices(id,40),pixels=tex.getContext('2d').getImageData(0,0,320,320).data;
    const retained=visibleRigIndices(pixels,mesh),full=rigIndices(mesh.divisions);
    if(!retained.length||retained.length>=full.length)throw Error('transparent culling '+id);
    tex.width=tex.height=1;
    for(const force of [false,true]){const r=createAnimalRigRenderer(img,row,id,'high',force);try{
     if(force&&r.kind!=='software')throw Error('fallback not used');
     if(!force&&r.kind==='webgl')hardware++;
     if(force)softwareCount++;
     const still=capture(r,rigPose(id,0,'still'));let visible=0,clear=0;for(let k=3;k<still.length;k+=4){if(still[k]>180)visible++;if(still[k]===0)clear++;}
     if(visible<1000||clear<1000)throw Error('silhouette '+id+' '+visible+' '+clear);
     ctx.clearRect(0,0,192,192);ctx.drawImage(img,0,row*320,320,320,0,0,192,192);const original=ctx.getImageData(0,0,192,192).data;
     if(delta(still,original)>15)throw Error('texture changed or flipped '+id+' '+delta(still,original));
     const start=capture(r,rigPose(id,0,'normal')),end=capture(r,rigPose(id,180,'normal'));if(delta(start,end)!==0)throw Error('seam '+id);
     const before=capture(r,rigPose(id,7.2,'normal')),after=capture(r,rigPose(id,7.24,'normal'));
     if(delta(before,after)>9)throw Error('abrupt movement '+id);
     const stageCapture=(t)=>{const pose=rigPose(id,t,'normal'),g=stageLayout(192,192,false,pose.stage,pose.hover,pose.jump);r.draw(pose);ctx.clearRect(0,0,192,192);ctx.drawImage(r.canvas,g.x,g.y,g.size,g.size);const data=ctx.getImageData(0,0,192,192).data;let sum=0,center=0;for(let k=3;k<data.length;k+=4){const alpha=data[k];sum+=alpha;center+=alpha*((k-3)/4%192);}if(sum<100000)throw Error('invisible stage '+id);return center/sum;};
     let left=Infinity,right=-Infinity;for(const t of [0,3.5,4.7,5.5,6.5,8,9.5,10]){const x=stageCapture(t);left=Math.min(left,x);right=Math.max(right,x);}if(right-left<3)throw Error('no early stage travel '+id+' '+(right-left));
     let movement=0;for(const t of [20,43,79,124,161])movement=Math.max(movement,delta(start,capture(r,rigPose(id,t,'normal'))));
     if(movement<.18)throw Error('frozen '+id+' '+movement);
     total++;
    }finally{r.dispose();r.dispose();r.draw(rigPose(id,0,'normal'));}}
   }document.body.textContent='RIG_BROWSER_OK '+total+' GPU '+hardware+' SOFTWARE '+softwareCount;
  }catch(e){document.body.textContent='RIG_BROWSER_FAILED '+e.message;}});`;
  const html=join(folder,'test.html');writeFileSync(html,'<!doctype html><html><body>'+images.map(s=>'<img src="'+s+'" hidden>').join('')+'<script>'+script+'</script></body></html>');
  const out=execFileSync(chrome!,['--headless','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking','--user-data-dir='+join(folder,'profile'),'--virtual-time-budget=20000','--dump-dom',pathToFileURL(html).href],{encoding:'utf8',timeout:40000,stdio:['ignore','pipe','ignore'],maxBuffer:8*1024*1024});
  const result=out.match(/<body>\s*(RIG_BROWSER_(?:OK|FAILED)[^<]*)<\/body>/)?.[1]||'RIG_BROWSER_NO_RESULT';console.log(result);expect(result).toMatch(/^RIG_BROWSER_OK 18 GPU [0-9]+ SOFTWARE 9$/);
 }finally{rmSync(folder,{recursive:true,force:true});}
},50000);
