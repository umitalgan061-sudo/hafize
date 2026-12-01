import {it,expect} from 'vitest';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
const chrome=['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!chrome)('decodes and paints all 54 transparent original poses in Chromium',()=>{
 const folder=mkdtempSync(join(tmpdir(),'hafize-realistic-browser-'));
 try{
  const sources=[0,1,2].map(i=>'data:image/webp;base64,'+readFileSync(new URL('../public/avatars/realistic-v1/pack-'+i+'.webp',import.meta.url)).toString('base64'));
  const script=`window.addEventListener('load',()=>{try{let count=0;const c=document.createElement('canvas');c.width=c.height=320;const ctx=c.getContext('2d',{willReadFrequently:true});for(const img of document.querySelectorAll('img')){if(!img.naturalWidth)throw Error('decode');for(let r=0;r<3;r++){let first=null;for(let f=0;f<6;f++){ctx.clearRect(0,0,320,320);ctx.drawImage(img,f*320,r*320,320,320,0,0,320,320);const pixels=ctx.getImageData(0,0,320,320).data;let visible=0,edge=0;for(let k=3;k<pixels.length;k+=4){if(pixels[k]>100){visible++;const x=((k-3)/4)%320,y=Math.floor((k-3)/1280);if(x<3||y<3||x>316||y>316)edge++;}}if(visible<3500||edge>20)throw Error('pose '+count+' '+visible+' '+edge);if(f===0)first=pixels;if(f===2){let delta=0;for(let k=0;k<pixels.length;k+=4)if(Math.abs(first[k+3]-pixels[k+3])+Math.abs(first[k]-pixels[k])>45)delta++;if(delta<250)throw Error('motion '+count+' '+delta);}count++;}}}document.body.textContent='REALISTIC_BROWSER_OK '+count;}catch(e){document.body.textContent='REALISTIC_BROWSER_FAILED '+e.message;}});`;
  const html=join(folder,'test.html');writeFileSync(html,'<!doctype html><html><body>'+sources.map(src=>'<img src="'+src+'" hidden>').join('')+'<script>'+script+'</script></body></html>');
  const out=execFileSync(chrome!,['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--user-data-dir='+join(folder,'profile'),'--virtual-time-budget=10000','--dump-dom',pathToFileURL(html).href],{encoding:'utf8',timeout:25000,stdio:['ignore','pipe','ignore'],maxBuffer:8*1024*1024});
  const result=out.match(/<body>\s*(REALISTIC_BROWSER_(?:OK|FAILED)[^<]*)<\/body>/)?.[1]||'REALISTIC_BROWSER_NO_RESULT';console.log(result);expect(result).toBe('REALISTIC_BROWSER_OK 54');
 }finally{rmSync(folder,{recursive:true,force:true});}
},35000);
