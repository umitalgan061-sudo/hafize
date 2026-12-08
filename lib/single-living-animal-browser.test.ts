import {it,expect} from 'vitest';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';
const chrome=['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
const read=(path:string)=>readFileSync(new URL('../public/'+path,import.meta.url),'utf8');
it.skipIf(!chrome)('never displays the retired owl during actual settings startup, slow loading, failure or voice state changes in Chromium',()=>{
 const folder=mkdtempSync(join(tmpdir(),'hafize-one-animal-'));
 try{
  const css=['styles.css','premium.css','voice-output.css','animal-avatar.css','design-system.css'].map(read).join('\n');
  const card=read('index.html').match(/<section class="utility-card voice-card"[^>]*>[\s\S]*?<\/section>/)?.[0];
  expect(card).toBeTruthy();
  const bridge=read('home-voice-luminous-core.js');
  const art=stripTypeScriptTypes(read('typed/animal-avatar-art.ts'),{mode:'transform'}).replace(/^export /gm,'');
  const settings=read('typed/animal-avatar-settings.ts').replace(/^import .*$/gm,'');
  const script=`
   window.fetch=async()=>new Response('{}',{status:404});
   `+bridge+`
   localStorage.setItem('hafize.voice-avatar.v1',JSON.stringify({avatar:'owl',rotation:'fixed',appearance:'classic'}));
   const A=(()=>{`+art+`\nreturn {ids,animals,defaults,normalize,active,art};})();
   let finishFrame,failFrame;
   function mountRealisticAnimal(host,id,options,onFailure){
    if(id!=='owl')throw Error('saved owl selection lost');
    const canvas=document.createElement('canvas');canvas.className='hz-realistic-canvas';host.append(canvas);
    finishFrame=()=>{canvas.getContext('2d').fillRect(0,0,10,10);host.dataset.realisticReady='true';host.dataset.avatarLoad='ready';};
    failFrame=()=>{canvas.remove();delete host.dataset.realisticReady;onFailure();};
    return {sync(){},dispose(){canvas.remove();delete host.dataset.realisticReady;}};
   }
   function drawRealisticThumbnail(){}
   `+settings+`
   (async()=>{try{
    const card=document.querySelector('.voice-card'),host=card.querySelector('.hz-living-animal-host');
    const stage=host.querySelector('.hz-animal-stage'),canvas=stage.querySelector('canvas');
    if(host.children.length!==1||stage.children.length!==1||card.dataset.avatarSelection!=='owl')throw Error('unexpected startup surface');
    const visible=el=>{const s=getComputedStyle(el);return s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)!==0;};
    const only=(ready)=>{if(stage.querySelector('svg')||visible(canvas)!==ready)throw Error('old artwork or unexpected live surface '+ready);};
    only(false);
    if(stage.dataset.avatarLoad!=='loading')throw Error('missing loading state');
    await new Promise(resolve=>setTimeout(resolve,350));only(false);
    finishFrame();only(true);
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
    failFrame();
    if(stage.children.length||stage.dataset.avatarLoad!=='failed')throw Error('failure resurrected visual');
    const stale=document.createElementNS('http://www.w3.org/2000/svg','svg');stale.setAttribute('class','hz-animal-svg');stage.append(stale);
    if(visible(stale))throw Error('cached old vector visible');stale.remove();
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
