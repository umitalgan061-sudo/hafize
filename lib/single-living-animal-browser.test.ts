import {it,expect} from 'vitest';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
const chrome=['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
const read=(path:string)=>readFileSync(new URL('../public/'+path,import.meta.url),'utf8');
it.skipIf(!chrome)('keeps exactly one visible animal surface, static on failure, across voice states in Chromium',()=>{
 const folder=mkdtempSync(join(tmpdir(),'hafize-one-animal-'));
 try{
  const css=['styles.css','premium.css','voice-output.css','animal-avatar.css','design-system.css'].map(read).join('\n');
  const card=read('index.html').match(/<section class="utility-card voice-card"[^>]*>[\s\S]*?<\/section>/)?.[0];
  expect(card).toBeTruthy();
  const bridge=read('home-voice-luminous-core.js');
  const script=`
   window.fetch=async()=>new Response('{}',{status:404});
   `+bridge+`
   (async()=>{try{
    const card=document.querySelector('.voice-card'),host=card.querySelector('.hz-living-animal-host');
    if(host.children.length)throw Error('legacy stage already mounted');
    const stage=document.createElement('div');stage.className='hz-animal-stage';host.append(stage);
    stage.innerHTML='<svg class="hz-animal-svg" viewBox="0 0 10 10"><circle class="av-body" cx="5" cy="5" r="3"/></svg><canvas class="hz-realistic-canvas"></canvas>';
    const [poster,canvas]=stage.children;
    const visible=el=>{const s=getComputedStyle(el);return s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)!==0;};
    const only=(ready)=>{if(visible(poster)===visible(canvas)||visible(canvas)!==ready)throw Error('overlap or missing surface '+ready);};
    only(false);
    stage.dataset.realisticReady='true';only(true);
    document.dispatchEvent(new CustomEvent('hafize:voice-input-state',{detail:{source:'voice-input',listening:true}}));
    if(card.dataset.dialogueState!=='listening')throw Error('listening');
    only(true);
    document.dispatchEvent(new CustomEvent('hafize:voice-input-state',{detail:{source:'voice-input',listening:false}}));
    card.classList.add('thinking');await Promise.resolve();if(card.dataset.dialogueState!=='thinking')throw Error('thinking');
    only(true);
    card.classList.remove('thinking');
    document.dispatchEvent(new CustomEvent('hafize:voice-output-state',{detail:{source:'voice-output',speaking:true}}));
    if(card.dataset.dialogueState!=='speaking')throw Error('speaking');
    only(true);
    if(window.HafizePortrait.mount(host,'invalid').ok!==false||host.children.length!==1)throw Error('studio overlay');
    delete stage.dataset.realisticReady;only(false);
    if(poster.getAnimations({subtree:true}).length)throw Error('old animated fallback');
    document.dispatchEvent(new CustomEvent('hafize:voice-output-state',{detail:{source:'voice-output',speaking:false}}));
    if(card.dataset.dialogueState!=='idle')throw Error('idle');
    document.body.textContent='SINGLE_LIVING_ANIMAL_OK';
   }catch(e){document.body.textContent='SINGLE_LIVING_ANIMAL_FAILED '+e.message;}})();
  `;
  const file=join(folder,'test.html');
  writeFileSync(file,'<!doctype html><html data-theme="light"><head><style>'+css+'</style></head><body><main class="main"><aside class="utility-rail">'+card+'</aside></main><script>'+script+'</script></body></html>');
  const out=execFileSync(chrome!,['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--user-data-dir='+join(folder,'profile'),'--virtual-time-budget=3000','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','ignore'],maxBuffer:8*1024*1024});
  const result=out.match(/<body>\s*(SINGLE_LIVING_ANIMAL_(?:OK|FAILED)[^<]*)<\/body>/)?.[1]||'SINGLE_LIVING_ANIMAL_NO_RESULT';
  console.log(result);expect(result).toBe('SINGLE_LIVING_ANIMAL_OK');
 }finally{rmSync(folder,{recursive:true,force:true});}
},25000);
