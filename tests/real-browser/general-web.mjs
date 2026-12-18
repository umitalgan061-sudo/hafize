import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createLocalBrowserServer} from '../../browser-worker/local-server.mjs';
import {createEgressProxy} from '../../browser-worker/egress.mjs';
import {createHeadlessBrowser} from '../../lib/headless-browser.ts';
import {runAgent,userChanges} from '../../public/typed/browser-agent-driver.ts';
import {decideBrowserStep} from '../../lib/browser-agent-step.ts';

// General web on the owner's computer, end to end on the public internet:
// the companion's own egress proxy (general web on), its own Chromium with
// the same network flags, the local server, the panel loop and the server's
// step checks. Only the language model is scripted (CI has no model key).
// Then the protections: a public name that resolves to 127.0.0.1, and a
// public page's script trying loopback and cloud metadata, must all fail.
const tool=(args)=>({id:'t',model:'betikli-politika',choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'c',type:'function',function:{name:'browser_step',arguments:JSON.stringify(args)}}]}}]});
function scripted(payload){
 const text=payload.messages[1].content;
 const page=JSON.parse(text.slice(text.indexOf('```json\n')+8,text.lastIndexOf('\n```')));
 const host=(()=>{try{return new URL(page.url).hostname;}catch{return '';}})();
 const tried=s=>text.includes(s);
 if(!tried('navigate https://localtest.me/'))return tool({kind:'navigate',url:'https://localtest.me/',why:'Yerel adrese çözülen bir ad denensin.'});
 if(host!=='example.com'&&!tried('Geri git'))return host&&host!=='localtest.me'?tool({kind:'back',why:'Önceki sayfaya dön.'}):tool({kind:'navigate',url:'https://example.com/',why:'Hedef site.'});
 if(host==='example.com'&&!tried('Tıkla')){const link=page.elements.find(e=>e.role==='link');if(link)return tool({kind:'click',ref:link.ref,why:'Bağlantıyı izle.'});}
 return tool({kind:'done',message:page.title+' · '+(page.text||'').slice(0,60),why:'Sayfa okundu.'});
}

export async function verifyGeneralWeb(){
 const scope='3'.repeat(64),pairingCode='d'.repeat(64);
 let hits=0;const lan=createServer((_q,r)=>{hits++;r.end('ic ag');});
 await new Promise(r=>lan.listen(0,'127.0.0.1',r));
 const lanPort=lan.address().port;
 const proxy=createEgressProxy({generalWeb:true});
 const browser=createHeadlessBrowser({idleMs:15000,isolatedProxy:await proxy.start(),localSandbox:process.platform==='win32'});
 let raw,decisions=[],log=[];
 const events=[];
 const manager=createSessionManager({generalWeb:true,allowKeyboard:true,report:e=>events.push(e),browser:{openPage:async o=>(raw=await browser.openPage(o))}});
 const server=createLocalBrowserServer({manager,pairingCode,port:0,requestLimit:500});
 const url=await server.start()+'/v1/local';
 const send=async body=>{const r=await fetch(url,{method:'POST',headers:{Origin:'https://hafize-free.onrender.com',Authorization:'Bearer '+pairingCode,'X-Browser-Scope':scope,'Content-Type':'application/json'},body:JSON.stringify(body)});return r.json();};
 const fail=r=>{if(r.error)throw Object.assign(Error(r.error),{code:r.error});return r;};
 try{
  const probe=fail(await send({op:'probe'}));
  assert.equal(probe.sharedTab,2);assert.equal(probe.generalWeb,true);
  const opened=fail(await send({op:'open',url:'hafize:yeni-sekme'}));
  const id=opened.id;let cur={generation:opened.generation,revision:null};
  const agent=async action=>{const r=fail(await send({op:'agent',id,generation:cur.generation,revision:action.kind==='observe'?null:cur.revision,actionId:randomUUID(),expires:Date.now()+12000,action}));cur=r;return r;};
  const deps={signal:new AbortController().signal,observe:()=>agent({kind:'observe'}),act:a=>agent(a),approve:async()=>null,
   decide:async request=>{const r=await decideBrowserStep(request,{complete:async p=>scripted(p),signal:new AbortController().signal});decisions.push(r.decision.kind);return r;},
   state:()=>{},log:e=>log.push(e.result)};
  const state={goal:'example.com sitesini aç, bağlantıyı izle, geri dön ve sayfayı özetle',steps:0,history:[],web:true};
  const started=Date.now();
  const result=await runAgent(state,deps);
  assert.equal(result.outcome,'done',result.message+' | '+log.join(' / '));
  assert.ok(/Example Domain/.test(result.message),result.message);
  assert.ok(result.sources?.some(s=>s.url==='https://example.com/'&&Number.isFinite(s.at)),'kaynak listesi: '+JSON.stringify(result.sources));
  assert.equal(result.caution,undefined,'fiyatsız yanıta uyarı eklenmemeliydi');
  assert.deepEqual(decisions,['navigate','navigate','click','back','done'],decisions.join(','));
  assert.match(state.history[0].result,/^açılamadı/,'yerel adrese çözülen ad açılmamalıydı: '+state.history[0].result);
  assert.equal(state.history[2].result,'sayfa değişti','bağlantı izlenmedi');
  assert.equal(cur.url,'https://example.com/',state.history.map(h=>h.action+' → '+h.result).join(' / '));

  // A public page's own script cannot reach the owner's computer, the LAN or cloud metadata.
  const probes=await raw.evaluate(`Promise.all(['http://127.0.0.1:${lanPort}/','http://localhost:${lanPort}/','https://169.254.169.254/latest/meta-data/','https://10.0.0.1/','https://localtest.me/'].map(u=>fetch(u,{mode:'no-cors'}).then(()=>'ulaştı',()=>'engellendi')))`);
  assert.deepEqual(probes,['engellendi','engellendi','engellendi','engellendi','engellendi'],probes.join(','));
  assert.equal(hits,0);

  // The owner's own address bar: public https only, and only while holding control.
  await assert.rejects(send({op:'navigate',id,url:'https://example.org/'}).then(fail),e=>e.code==='BROWSER_CONTROL_CHANGED');
  fail(await send({op:'control',id,kind:'take'}));
  for(const bad of ['https://127.0.0.1/','http://example.org/','https://router.lan/'])await assert.rejects(send({op:'navigate',id,url:bad}).then(fail),e=>/^BROWSER_/.test(e.code),bad);
  const moved=fail(await send({op:'navigate',id,url:'https://example.org/'}));
  assert.equal(moved.url,'https://example.org/');
  const back=fail(await send({op:'history',id,direction:'back'}));
  assert.equal(back.url,'https://example.com/');
  await assert.rejects(send({op:'navigate',id,url:'https://localtest.me/'}).then(fail),e=>/^BROWSER_NETWORK_|^BROWSER_NAVIGATION_FAILED$/.test(e.code));

  // Tabs: a second tab is its own guarded page; a refused first page leaves no tab behind.
  assert.equal(probe.multiTab,3);
  // The refused address above left an empty page; start the tab checks from a real one.
  assert.equal(fail(await send({op:'navigate',id,url:'https://example.com/'})).url,'https://example.com/');
  const first=raw;
  const two=fail(await send({op:'tab',id,action:'open',url:'https://example.org/'}));
  assert.deepEqual(two.tabs.map(t=>[t.url,t.active]),[['https://example.com/',false],['https://example.org/',true]],JSON.stringify(two.tabs));
  assert.notEqual(raw,first);
  const tabProbes=await raw.evaluate(`Promise.all(['http://127.0.0.1:${lanPort}/','https://169.254.169.254/latest/meta-data/','https://10.0.0.1/'].map(u=>fetch(u,{mode:'no-cors'}).then(()=>'ulaştı',()=>'engellendi')))`);
  assert.deepEqual(tabProbes,['engellendi','engellendi','engellendi'],'ikinci sekme: '+tabProbes.join(','));
  await assert.rejects(send({op:'tab',id,action:'open',url:'https://localtest.me/'}).then(fail),e=>/^BROWSER_NETWORK_|^BROWSER_NAVIGATION_FAILED$/.test(e.code));
  assert.equal(fail(await send({op:'frame',id})).tabs.length,2,'açılamayan sekme kalmamalıydı');
  const switched=fail(await send({op:'tab',id,action:'switch',index:0}));
  assert.equal(switched.url,'https://example.com/');
  // Back to Hafize: structured tab steps only.
  const returned=fail(await send({op:'control',id,kind:'return'}));
  cur={generation:returned.generation,revision:null};
  await agent({kind:'observe'});
  const agentSwitch=await agent({kind:'tab',index:1});
  assert.equal(agentSwitch.status,'tab_switched');assert.equal(agentSwitch.url,'https://example.org/');
  const agentClose=await agent({kind:'closetab',index:1});
  assert.equal(agentClose.tabs.length,1);assert.equal(agentClose.url,'https://example.com/');
  assert.equal(hits,0);
  // A window the page opens itself (target=_blank) becomes a guarded tab; one aimed
  // at the owner's computer is closed unopened and never reaches it.
  fail(await send({op:'control',id,kind:'take'}));
  const link=href=>first.evaluate(`(()=>{document.getElementById('hz-pop')?.remove();const a=document.createElement('a');a.id='hz-pop';a.target='_blank';a.href=${JSON.stringify(href)};a.textContent='aç';a.style.cssText='position:fixed;left:0;top:0;width:400px;height:300px;display:block;background:#ddd;z-index:2147483647';document.body.append(a);return true;})()`);
  const popupFrames=async want=>{const seen=[];for(let i=0;i<12;i++){const f=fail(await send({op:'frame',id}));if(f.popup)seen.push(f.popup);if(want(f,seen))return {f,seen};await new Promise(r=>setTimeout(r,500));}const f=fail(await send({op:'frame',id}));throw Error('açılır pencere beklenen sonuca varmadı: '+JSON.stringify({tabs:f.tabs?.map(t=>t.url),seen}));};
  await link(`http://127.0.0.1:${lanPort}/acilir`);
  const lanClick=fail(await send({op:'input',id,action:{kind:'click',x:100,y:100}}));
  const refused=await popupFrames((f,seen)=>[lanClick.popup,...seen].includes('refused'));
  assert.equal(refused.f.tabs.length,1,'yerel adrese açılan pencere sekme olmamalıydı');
  assert.equal(hits,0,'açılır pencere yerel sunucuya ulaştı');
  const before=raw;
  await link('https://example.org/');
  const click=fail(await send({op:'input',id,action:{kind:'click',x:100,y:100}}));
  const adopted=await popupFrames(f=>f.tabs.length===2);
  assert.ok([click.popup,...adopted.seen].includes('opened'),'yeni pencere notu gelmedi');
  assert.deepEqual(adopted.f.tabs.map(t=>[t.url,t.active]),[['https://example.com/',false],['https://example.org/',true]],JSON.stringify(adopted.f.tabs));
  assert.notEqual(raw,before,'açılır pencere korumalı yeni sayfada açılmadı');
  const popupProbes=await raw.evaluate(`Promise.all(['http://127.0.0.1:${lanPort}/','https://169.254.169.254/latest/meta-data/'].map(u=>fetch(u,{mode:'no-cors'}).then(()=>'ulaştı',()=>'engellendi')))`);
  assert.deepEqual(popupProbes,['engellendi','engellendi'],'açılır pencere sekmesi: '+popupProbes.join(','));
  assert.equal(hits,0);
  // Page facts: a visible data table and the site's schema.org offer reach Hafize
  // as structured data; a layout table with a field and a hidden table do not.
  const factsReturned=fail(await send({op:'control',id,kind:'return'}));
  cur={generation:factsReturned.generation,revision:null};
  await raw.evaluate(`(()=>{const m=document.createElement('section');m.innerHTML='<table id="hz-fiyat"><caption>Tarifeler</caption><thead><tr><th>Paket</th><th>Fiyat</th></tr></thead><tbody><tr><td>Temel</td><td>199 TL</td></tr><tr><td>Pro</td><td>349 TL</td></tr></tbody></table><table><tr><td><input value="x"></td><td>form</td></tr><tr><td>a</td><td>b</td></tr></table><table style="display:none"><tr><td>gizli</td><td>1</td></tr><tr><td>gizli</td><td>2</td></tr></table>';document.body.append(m);const j=document.createElement('script');j.type='application/ld+json';j.textContent=JSON.stringify({'@context':'https://schema.org','@type':'Product',name:'Kulaklık',offers:{'@type':'Offer',price:'1299.90',priceCurrency:'TRY',availability:'https://schema.org/InStock'}});document.head.append(j);return true;})()`);
  const facts=await agent({kind:'observe'});
  assert.deepEqual(facts.tables,[{caption:'Tarifeler',headers:['Paket','Fiyat'],rows:[['Temel','199 TL'],['Pro','349 TL']]}],JSON.stringify(facts.tables));
  assert.deepEqual(facts.offers,[{name:'Kulaklık',price:'1299.90',currency:'TRY',availability:'in_stock'}],JSON.stringify(facts.offers));
  // Handoff on a public site: Hafize is choosing a step → the owner takes control →
  // the late step is refused → the owner types → gives it back → Hafize reads the
  // page again, sees the owner's change, leaves it alone and finishes. Same page throughout.
  await raw.evaluate(`(()=>{const f=document.createElement('form');f.method='get';f.style.cssText='position:fixed;left:0;top:0;z-index:2147483647;background:#fff;padding:12px';f.innerHTML='<label>Not <input id="hz-not" name="not" style="width:320px;height:40px"></label>';f.addEventListener('submit',e=>e.preventDefault());document.body.append(f);return true;})()`);
  const loadedAt=await raw.evaluate('performance.timeOrigin');
  const noteValue=()=>raw.evaluate(`document.getElementById('hz-not').value`);
  let release;const held=new Promise(r=>release=r);
  const seenChanges=[];
  const handState={goal:'Not alanına hafize yaz ve sonucu söyle',steps:0,history:[],web:true};
  const handDeps={...deps,decide:async request=>{
   const field=request.page.elements.find(e=>e.name==='Not');
   assert.ok(field,'Not alanı modele gösterilmedi');
   if(request.step===0){await held;return {decision:{kind:'type',ref:field.ref,text:'hafize',why:'Alanı doldur.'},modelMs:1,model:'betikli-politika',step:0};}
   seenChanges.push(...request.changes);
   return {decision:{kind:'done',message:'Not alanında: '+field.value,why:'Kullanıcı alanı doldurdu.'},modelMs:1,model:'betikli-politika',step:request.step};
  }};
  const firstRun=runAgent(handState,handDeps).then(r=>({r}),e=>({e}));
  await new Promise(r=>setTimeout(r,300));
  const beforeTake=handState.last;
  fail(await send({op:'control',id,kind:'take'}));
  release();
  const late=await firstRun;
  assert.equal(late.e?.code,'BROWSER_CONTROL_CHANGED','devirden sonra gelen eski adım reddedilmedi: '+JSON.stringify(late.r||String(late.e)));
  assert.equal(await noteValue(),'','eski model kararı uygulandı');
  const box=await raw.evaluate(`(()=>{const r=document.getElementById('hz-not').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`);
  fail(await send({op:'input',id,action:{kind:'click',x:box.x,y:box.y}}));
  fail(await send({op:'input',id,action:{kind:'text',text:'kullanıcı notu'}}));
  assert.equal(await noteValue(),'kullanıcı notu');
  const given=fail(await send({op:'control',id,kind:'return'}));
  cur={generation:given.generation,revision:null};
  const reread=await agent({kind:'observe'});
  const changes=userChanges(beforeTake,reread);
  assert.deepEqual(changes,[{name:'Not',from:'',to:'kullanıcı notu'}],JSON.stringify(changes));
  const resumed=await runAgent(handState,handDeps,changes);
  assert.equal(resumed.outcome,'done',resumed.message);
  assert.match(resumed.message,/kullanıcı notu/);
  assert.deepEqual(seenChanges,changes,'model kullanıcının değişikliğini görmedi');
  assert.equal(await noteValue(),'kullanıcı notu','kullanıcının girişi ezildi');
  assert.equal(await raw.evaluate('performance.timeOrigin'),loadedAt,'devir sırasında sayfa yenilendi');
  // Short spoken moves run without a model call: the decide below must never be reached.
  await raw.evaluate(`(()=>{const d=document.createElement('div');d.id='hz-uzun';d.style.height='3000px';document.body.append(d);})()`);
  const noModel={...deps,decide:async()=>{throw Error('kısa komutta model çağrıldı');}};
  const down=await runAgent({goal:'Biraz aşağı kaydır.',steps:0,history:[],web:true},noModel);
  assert.deepEqual(down,{outcome:'done',message:'Aşağı kaydırdım.'},JSON.stringify(down));
  assert.ok(cur.scroll?.y>0,'sayfa kaymadı: '+JSON.stringify(cur.scroll));
  assert.ok(await raw.evaluate('scrollY')>0,'gerçek sayfa kaymadı');
  const other=await runAgent({goal:'Diğer sekmeye geç.',steps:0,history:[],web:true},noModel);
  assert.equal(other.outcome,'done',other.message);
  assert.match(other.message,/^1\. sekmeye geçtim: Example Domain/);
  assert.deepEqual(cur.tabs.map(t=>[t.url,t.active]),[['https://example.com/',true],['https://example.org/',false]],JSON.stringify(cur.tabs));
  const prevTab=await runAgent({goal:'Önceki sekmeye dön.',steps:0,history:[],web:true},noModel);
  assert.equal(prevTab.outcome,'done',prevTab.message);
  assert.match(prevTab.message,/^2\. sekmeye geçtim/);
  assert.deepEqual(cur.tabs.map(t=>[t.url,t.active]),[['https://example.com/',false],['https://example.org/',true]],JSON.stringify(cur.tabs));
  fail(await send({op:'close',id}));
  return `betikli politika (LLM değil) + gerçek Chromium + gerçek internet: ${state.steps} adım, ${Math.round((Date.now()-started)/100)/10} sn; yerel adrese çözülen ad, sayfa betiğinden yerel ağ ve bulut meta veri istekleri engellendi (yerel sunucuya ulaşan: ${hits}); iki sekme açıldı, ikinci sekmede de aynı engeller doğrulandı; sitenin açtığı pencere korumalı sekmeye dönüştü, yerel adrese açılan pencere açılmadı; sayfadaki görünür tablo ve sitenin ürün verisi yapılandırılmış okundu, form ve gizli tablo alınmadı; devirde Hafize'nin geç kalan adımı reddedildi, kullanıcının yazdığı korundu, sayfa yenilenmedi ve görev aynı sayfada tamamlandı; “Biraz aşağı kaydır.”, “Diğer sekmeye geç.” ve “Önceki sekmeye dön.” model çağrılmadan çalıştı`;
 }catch(error){
  const trail=events.slice(-6).map(e=>[e.event,e.op,e.code,e.ms].filter(x=>x!==undefined).join(':')).join(' ; ');
  throw Error(String(error?.code==='ERR_ASSERTION'?error.message:error?.code||error?.message||error).split('\n')[0].slice(0,300)+' | adımlar: '+decisions.join(',')+' | sonuçlar: '+log.join(' / ')+' | olaylar: '+trail);
 }finally{await manager.dispose();await server.close();browser.shutdown();proxy.close();lan.close();}
}
