import {createServer} from 'node:http';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createLocalBrowserServer} from '../../browser-worker/local-server.mjs';

// The owner's own browsing with a paired general-web companion: the panel's
// address bar opens the address in the real (local) Chromium tab with the
// owner in control, not in an embedded frame that many sites refuse. A second
// address stays in the same session; a chat task then hands the open page to
// Hafize. The decide callback is scripted (CI has no model key).
const PAGE=`<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="/browser-panel.css"><style>:root{--card:white;--panel:#f7f7fa;--line:#ccc;--accent:#327687}body{font:16px system-ui;color:#132f42}</style><script type=module>
import {createBrowserPanel} from '/typed/browser-panel.ts';
window.reports=[];window.goals=[];
const decide=async r=>{window.goals.push(r.goal);return {decision:{kind:'done',message:r.page.title||'okundu',why:''},modelMs:1,model:'betikli',step:r.step};};
window.panel=createBrowserPanel({decide,report:m=>window.reports.push(m)});panel.open();
</script>`;
export async function verifyPanelBrowse(browser){
 const origin='http://127.0.0.1:19809';
 const pages=[];
 const manager=createSessionManager({generalWeb:true,allowKeyboard:true,browser:{async openPage(){
  const p=await browser.newPage({viewport:{width:1100,height:800}});pages.push(p);
  const c=await p.context().newCDPSession(p);
  return {evaluate:e=>p.evaluate(e),send:(m,a)=>c.send(m,a),close:()=>p.close(),waitForLoad:ms=>p.waitForLoadState('load',{timeout:ms}).then(()=>true,()=>false)};
 }}});
 const server=createLocalBrowserServer({manager,pairingCode:'c'.repeat(64),origins:[origin],port:0});
 const local=await server.start();
 let web,p;try{
  p=await browser.newPage({viewport:{width:1360,height:900}});p.setDefaultTimeout(15000);
  web=createServer((req,res)=>{
   const path=new URL(origin+req.url).pathname;
   const send=(type,body)=>{res.setHeader('Content-Type',type);res.end(body);};
   if(path==='/')return send('text/html',PAGE);
   if(path.endsWith('.css'))return send('text/css',readFileSync('public'+path));
   if(/^\/typed\/[a-z-]+\.ts$/.test(path))return send('text/javascript',stripTypeScriptTypes(readFileSync('public'+path,'utf8').replace('http://127.0.0.1:18787/v1/local',local+'/v1/local')));
   res.end();
  });
  await new Promise(done=>web.listen(19809,'127.0.0.1',done));await p.goto(origin);
  const click=name=>p.getByText(name,{exact:true}).click();
  await click('Yerel motoru bağla');
  await p.locator('input[type=password]').fill('c'.repeat(64));
  await click('Bağlan');
  await p.getByText('Yerel ✓').waitFor();
  const openAddress=async value=>{await p.getByLabel('İnternet adresi').fill(value);await click('Aç');};
  await openAddress('example.com');
  await p.locator('.hz-handoff[data-controller="user"][data-url^="https://example.com"]').waitFor();
  if(await p.locator('iframe.hz-browser-frame').count())throw Error('gömülü çerçeve açıldı');
  if(!/senin kontrolünde/.test(await p.locator('.hz-handoff').innerText()))throw Error('motor etiketi yok');
  if(await p.getByText('Hafize’ye geri ver',{exact:true}).isVisible())throw Error('model olmadan geri ver düğmesi görünüyor');
  const shared=pages[0];
  if(!shared.url().startsWith('https://example.com'))throw Error('gerçek sekme example.com değil: '+shared.url());
  const session=await p.locator('.hz-handoff').getAttribute('data-session');
  // While the live tab is open, its own address bar takes over from the panel's.
  await p.getByLabel('Adres',{exact:true}).fill('https://www.iana.org/');await click('Git');
  await p.locator('.hz-handoff[data-url^="https://www.iana.org"]').waitFor();
  // An address from the chat (panel.open) goes to the same live tab too.
  if(await p.evaluate(()=>panel.open('https://example.org/'))!==true)throw Error('sohbetten adres açılmadı');
  await p.locator('.hz-handoff[data-url^="https://example.org"]').waitFor();
  await p.getByLabel('Adres',{exact:true}).fill('https://www.iana.org/');await click('Git');
  await p.locator('.hz-handoff[data-url^="https://www.iana.org"]').waitFor();
  if(await p.locator('.hz-handoff').getAttribute('data-session')!==session||pages.length!==1)throw Error('ikinci adres yeni oturum açtı');
  const started=await p.evaluate(()=>panel.agentTask('Sayfanın başlığını söyle'));
  if(!/adımları ben seçeceğim|gerekli herkese açık sitelere/.test(started))throw Error('görev başlamadı: '+started);
  await p.waitForFunction(()=>window.reports.some(m=>m.startsWith('Tamamlandı:')));
  const goal=(await p.evaluate(()=>window.goals))[0]||'';
  if(!goal.includes('Şu an açık sayfa: https://www.iana.org/'))throw Error('açık sayfa göreve geçmedi: '+goal);
  await click('Durdur');
  await p.locator('.hz-handoff').waitFor({state:'detached'});
  return 'Adres çubuğu (eşleşmiş yerel motor, genel web): example.com gerçek canlı sekmede kullanıcı kontrolünde açıldı, gömülü çerçeve yok; canlı sekmenin adres çubuğundan ve sohbetten gelen adresler aynı oturumda; sohbet görevi açık sayfayla Hafize’ye geçti (betikli karar, LLM değil)';
 }catch(error){
  const screen=p?await p.locator('body').innerText().catch(()=>''):'';
  throw Error(String(error?.message||error).split('\n')[0]+' · panel: '+screen.replace(/\s+/g,' ').slice(0,400));
 }finally{web?.close();await p?.close();await manager.dispose();await server.close();}
}
