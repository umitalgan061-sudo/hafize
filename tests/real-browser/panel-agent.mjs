import {createServer} from 'node:http';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createLocalBrowserServer} from '../../browser-worker/local-server.mjs';

// The panel's model mode in a real page: a chat task opens the live tab, each
// step comes from the decide callback (here a scripted policy in the page, not
// an LLM), the owner takes control from the panel while Hafize is choosing,
// edits the tab, gives it back, and approves the one send on the panel card.
const PAGE=`<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="/browser-panel.css"><style>:root{--card:white;--panel:#f7f7fa;--line:#ccc;--accent:#327687}body{font:16px system-ui;color:#132f42}</style><script type=module>
import {createBrowserPanel} from '/typed/browser-panel.ts';
window.reports=[];let held=false;
const decide=async(r,signal)=>{
 const el=n=>r.page.elements.find(e=>e.name===n),ch=n=>r.changes.some(c=>c.name===n);
 if(r.step===1&&!held){held=true;await new Promise((ok,no)=>{window.waiting=true;signal.addEventListener('abort',()=>no(new DOMException('iptal','AbortError')),{once:true});});}
 const d=r.history.some(h=>h.result==='gönderildi')?{kind:'done',message:r.page.headings.join(' · '),why:''}
  :!el('Şehir').value?{kind:'type',ref:el('Şehir').ref,text:'Ankara',why:''}
  :(el('Filtre').value!=='Otel'&&!ch('Filtre'))?{kind:'select',ref:el('Filtre').ref,option:'Otel',why:''}
  :{kind:'submit',ref:el('Ara').ref,why:''};
 return {decision:d,modelMs:1,model:'betikli',step:r.step};
};
window.panel=createBrowserPanel({decide,report:m=>window.reports.push(m)});panel.open();
</script>`;
export async function verifyPanelAgent(browser){
const origin='http://127.0.0.1:19808';
let shared;
const manager=createSessionManager({allowExercise:true,allowKeyboard:true,browser:{async openPage(){
 const p=await browser.newPage({viewport:{width:1100,height:800}});shared=p;
 const c=await p.context().newCDPSession(p);
 return {evaluate:e=>p.evaluate(e),send:(m,a)=>c.send(m,a),close:()=>p.close()};
}}});
const server=createLocalBrowserServer({manager,pairingCode:'b'.repeat(64),origins:[origin],port:0});
const local=await server.start();
let web,p;try{
 p=await browser.newPage({viewport:{width:1360,height:900}});
 p.setDefaultTimeout(10000);
 web=createServer((req,res)=>{
  const path=new URL(origin+req.url).pathname;
  const send=(type,body)=>{res.setHeader('Content-Type',type);res.end(body);};
  if(path==='/')return send('text/html',PAGE);
  if(path.endsWith('.css'))return send('text/css',readFileSync('public'+path));
  if(/^\/typed\/[a-z-]+\.ts$/.test(path))return send('text/javascript',stripTypeScriptTypes(readFileSync('public'+path,'utf8').replace('http://127.0.0.1:18787/v1/local',local+'/v1/local')));
  res.end();
 });
 await new Promise(done=>web.listen(19808,'127.0.0.1',done));await p.goto(origin);
 const click=name=>p.getByText(name,{exact:true}).click();
 await click('Yerel motoru bağla');
 await p.locator('input[type=password]').fill('b'.repeat(64));
 await click('Bağlan');
 await p.getByText('Yerel ✓').waitFor();
 const started=await p.evaluate(()=>panel.agentTask('Canlı sekmede Ankara için otel ara'));
 if(!/adımları ben seçeceğim/.test(started))throw Error('görev başlamadı: '+started);
 await p.getByText('Görev: Canlı sekmede Ankara için otel ara').waitFor();
 await p.getByText(/adımları Hafize’nin modeli seçiyor/).waitFor();
 // Hafize typed Ankara and is choosing the next step when the owner takes control.
 await p.waitForFunction(()=>window.waiting===true);
 const first=shared,nonce=await shared.evaluate(()=>window.sample.nonce);
 const session=await p.locator('.hz-handoff').getAttribute('data-session');
 if(await shared.locator('input').inputValue()!=='Ankara')throw Error('Hafize Ankara yazmadı');
 await click('Kontrolü devral');
 await p.getByText('Kontrol sende',{exact:true}).waitFor();
 await p.locator('.hz-handoff[data-agent-state="paused"]').waitFor();
 if(await shared.locator('select').inputValue()!=='Tümü')throw Error('devirden sonra Hafize seçim yaptı');
 const box=await shared.locator('input').boundingBox(),img=await p.locator('.hz-handoff img').boundingBox();
 await p.mouse.click(img.x+(box.x+box.width/2)*img.width/1100,img.y+(box.y+box.height/2)*img.height/800);
 const idle=()=>p.locator('.hz-handoff[data-input-idle="true"]').waitFor();
 await idle();
 const key=async k=>{await p.getByRole('button',{name:'Tuş '+k,exact:true}).click();await idle();};
 await key('End');
 for(let i=0;i<6;i++)await key('Backspace');
 await p.getByLabel('Canlı sayfaya yaz').fill('Eskişehir');
 await click('Yaz');await idle();
 await key('Tab');await key('ArrowDown');await key('ArrowDown');
 if(await shared.locator('input').inputValue()!=='Eskişehir'||await shared.locator('select').inputValue()!=='Müze')throw Error('elle düzenleme sayfaya ulaşmadı');
 await click('Hafize’ye geri ver');
 await p.locator('.hz-handoff[data-changes="2"]').waitFor();
 await p.getByText('Gönderimi onayla',{exact:true}).waitFor();
 if(await shared.evaluate(()=>window.sample.count)!==0)throw Error('onaysız gönderim');
 if(await shared.locator('select').inputValue()!=='Müze')throw Error('Hafize kullanıcının seçimini değiştirdi');
 await click('Gönderimi onayla');
 await p.waitForFunction(()=>window.reports.some(m=>m.startsWith('Tamamlandı:')));
 const report=(await p.evaluate(()=>window.reports)).join(' | ');
 if(!report.includes('Sonuçlar · Eskişehir · Müze'))throw Error('sonuç doğrulanmadı: '+report);
 const sample=await shared.evaluate(()=>window.sample);
 if(shared!==first||sample.nonce!==nonce||sample.count!==1)throw Error('aynı sekme veya tek gönderim doğrulanamadı');
 if(await p.locator('.hz-handoff').getAttribute('data-session')!==session)throw Error('oturum değişti');
 // A follow-up from the chat continues in the same tab and session; nothing is sent again.
 if(await p.evaluate(()=>panel.liveActive())!==true)throw Error('canlı sekme etkin görünmüyor');
 const before=(await p.evaluate(()=>window.reports)).length;
 const again=await p.evaluate(()=>panel.agentTask('Sonuç başlığını tekrar oku'));
 if(!/Aynı canlı sekmede devam/.test(again))throw Error('takip görevi başlamadı: '+again);
 await p.getByText('Görev: Sonuç başlığını tekrar oku').waitFor();
 await p.waitForFunction(n=>window.reports.length>n&&window.reports.at(-1).startsWith('Tamamlandı:'),before);
 if(await shared.evaluate(()=>window.sample.count)!==1||shared!==first)throw Error('takip görevi aynı sekmede kalmadı veya yeniden gönderdi');
 if(await p.locator('.hz-handoff').getAttribute('data-session')!==session)throw Error('takip görevinde oturum değişti');
 const steps=await p.locator('.hz-handoff-log li').count();
 await click('Durdur');
 await p.locator('.hz-handoff').waitFor({state:'detached'});
 await shared.waitForEvent('close',{timeout:5000}).catch(()=>{});
 if(!shared.isClosed())throw Error('Durdur sekmeyi kapatmadı');
 return 'Panel model kipinde (betikli politika, LLM değil): sohbet görevi paneli açtı, karar sırasında devir, elle Eskişehir/Müze, geri verince 2 değişiklik okundu, onay kartıyla tek gönderim; sohbetten gelen takip görevi aynı sekme ve oturumda sürdü; son görev günlüğünde '+steps+' adım';
}catch(error){
 const screen=p?await p.locator('body').innerText().catch(()=>''):'';
 throw Error(String(error?.message||error).split('\n')[0]+' · panel: '+screen.replace(/\s+/g,' ').slice(0,400));
}finally{web?.close();await p?.close();await manager.dispose();await server.close()}
}
