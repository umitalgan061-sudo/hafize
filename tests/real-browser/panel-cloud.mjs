import {createServer} from 'node:http';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createEgressProxy} from '../../browser-worker/egress.mjs';
import {createHeadlessBrowser} from '../../lib/headless-browser.ts';
import {createCloudSharedBrowser} from '../../lib/cloud-shared-browser.ts';

// The owner's live tab on the cloud worker, with no local companion: the
// panel asks the main app (/api/browser/cloud), the main app's own gate
// (createCloudSharedBrowser: operation list, hashed owner/session, deadline)
// forwards to the worker's session manager, which drives real Chromium. Only
// the HTTP hop between the two Render services is replaced by a direct call.
const PAGE=`<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="/browser-panel.css"><style>:root{--card:white;--panel:#f7f7fa;--line:#ccc;--accent:#327687}body{font:16px system-ui;color:#132f42}</style><script type=module>
import {createBrowserPanel} from '/typed/browser-panel.ts';
window.reports=[];window.goals=[];
const decide=async r=>{window.goals.push(r.goal);return {decision:{kind:'done',message:r.page.title||'okundu',why:''},modelMs:1,model:'betikli',step:r.step};};
const post=async(body,signal)=>{const r=await fetch('/api/browser/cloud',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});const j=await r.json();if(!r.ok)throw Object.assign(Error(j.error),{code:j.error});return j;};
const probe=signal=>fetch('/api/browser/cloud',{signal}).then(r=>r.json());
window.panel=createBrowserPanel({decide,report:m=>window.reports.push(m),cloud:{post,probe}});panel.open();
</script>`;
export async function verifyPanelCloud(browser){
 const origin='http://127.0.0.1:19810';
 const pages=[];
 const proxy=createEgressProxy({generalWeb:true});
 const worker=createHeadlessBrowser({idleMs:15000,isolatedProxy:await proxy.start(),localSandbox:process.platform==='win32'});
 const events=[];
 const manager=createSessionManager({generalWeb:true,allowKeyboard:true,report:e=>events.push(e),browser:{async openPage(options){
  const p=await worker.openPage(options);pages.push(p);return p;
 }}});
 const forwarded=[];
 // Stands in for the worker's /v1/session: same scope/owner headers, the purpose header required.
 const toWorker=async(url,init)=>{
  const h=new Headers(init.headers);
  if(h.get('x-browser-purpose')!=='owner-general-web')return Response.json({error:'BROWSER_TARGET_NOT_ALLOWED'},{status:403});
  const body=JSON.parse(init.body);forwarded.push(body.op);
  try{return Response.json(await manager.execute(h.get('x-browser-scope'),body,h.get('x-browser-owner')));}
  catch(error){return Response.json({error:error?.code||'BROWSER_WORKER_FAILED'},{status:error?.status||500});}
 };
 const cloud=createCloudSharedBrowser({HAFIZE_BROWSER_WORKER_ORIGIN:'https://hafize-browser-worker.onrender.com',HAFIZE_BROWSER_WORKER_TOKEN:'d'.repeat(64),HAFIZE_CLOUD_GENERAL_WEB:'owner-only'},toWorker);
 const principal={ownerId:'owner-test',sessionId:'session-test'};
 let web,p;try{
  if(!cloud.enabled)throw Error('bulut genel web anahtarı açılmadı');
  p=await browser.newPage({viewport:{width:1360,height:900}});p.setDefaultTimeout(20000);
  web=createServer(async(req,res)=>{
   const path=new URL(origin+req.url).pathname;
   const send=(type,body,status=200)=>{res.statusCode=status;res.setHeader('Content-Type',type);res.end(body);};
   if(path==='/')return send('text/html',PAGE);
   if(path==='/api/browser/cloud'){
    if(req.method==='GET')return send('application/json',JSON.stringify({ok:true,generalWeb:cloud.enabled}));
    let raw='';for await(const c of req)raw+=c;
    try{return send('application/json',JSON.stringify(await cloud.execute(principal,JSON.parse(raw))));}
    catch(error){return send('application/json',JSON.stringify({error:error?.code||'BROWSER_WORKER_FAILED'}),error?.status||502);}
   }
   if(path.endsWith('.css'))return send('text/css',readFileSync('public'+path));
   if(/^\/typed\/[a-z-]+\.ts$/.test(path))return send('text/javascript',stripTypeScriptTypes(readFileSync('public'+path,'utf8')));
   res.end();
  });
  await new Promise(done=>web.listen(19810,'127.0.0.1',done));await p.goto(origin);
  await p.waitForFunction(()=>window.panel.liveWeb());
  if(await p.getByText('Yerel ✓').count())throw Error('yerel motor bağlı görünüyor');
  const click=name=>p.getByText(name,{exact:true}).click();
  await p.getByLabel('İnternet adresi').fill('example.com');await click('Aç');
  await p.locator('.hz-handoff[data-controller="user"][data-url^="https://example.com"]').waitFor();
  if(await p.locator('iframe.hz-browser-frame').count())throw Error('gömülü çerçeve açıldı');
  const label=await p.locator('.hz-handoff').innerText();
  if(!/Bulut Chromium/.test(label)||!/senin kontrolünde/.test(label))throw Error('bulut motor etiketi yok');
  const actual=await pages[0].evaluate('location.href');
  if(!actual.startsWith('https://example.com'))throw Error('gerçek sekme example.com değil: '+actual);
  const session=await p.locator('.hz-handoff').getAttribute('data-session');
  await p.getByLabel('Adres',{exact:true}).fill('https://www.iana.org/');await click('Git');
  await p.locator('.hz-handoff[data-url^="https://www.iana.org"]').waitFor();
  // Private addresses are refused before anything is sent.
  const before=forwarded.length;
  await p.getByLabel('Adres',{exact:true}).fill('https://127.0.0.1/');await click('Git');
  await p.getByText(/Yalnız herkese açık https/).first().waitFor();
  if(forwarded.length!==before)throw Error('özel adres işçiye gitti');
  const started=await p.evaluate(()=>panel.agentTask('Sayfanın başlığını söyle'));
  if(!/adımları ben seçeceğim/.test(started))throw Error('görev başlamadı: '+started);
  await p.waitForFunction(()=>window.reports.some(m=>m.startsWith('Tamamlandı:')));
  if(await p.locator('.hz-handoff').getAttribute('data-session')!==session||pages.length!==1)throw Error('sohbet görevi aynı bulut oturumunda kalmadı');
  const goal=(await p.evaluate(()=>window.goals))[0]||'';
  if(!goal.includes('Şu an açık sayfa: https://www.iana.org/'))throw Error('açık sayfa göreve geçmedi: '+goal);
  await click('Durdur');
  await p.locator('.hz-handoff').waitFor({state:'detached'});
  if(!forwarded.includes('close'))throw Error('bulut oturumu kapatılmadı');
  return 'Bulut canlı sekmesi (yerel motor yok): ana uygulamanın kapısı ve işçinin oturum yöneticisi üzerinden example.com gerçek Chromium’da kullanıcı kontrolünde açıldı; özel adres işçiye gitmedi; sohbet görevi aynı oturumda Hafize’ye geçti (betikli karar, LLM değil); Durdur oturumu kapattı. '+forwarded.length+' istek';
 }catch(error){
  const screen=p?await p.locator('body').innerText().catch(()=>''):'';
  throw Error(String(error?.message||error).split('\n')[0]+' · panel: '+screen.replace(/\s+/g,' ').slice(0,400)+' · ops: '+forwarded.slice(-10).join(',')+' · worker: '+events.slice(-8).map(e=>[e.event,e.op,e.code].filter(Boolean).join(':')).join(' / '));
 }finally{web?.close();await p?.close();await manager.dispose();worker.shutdown();proxy.close();}
}
