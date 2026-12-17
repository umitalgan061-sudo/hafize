import {createServer} from 'node:http';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {createSessionManager} from '../../browser-worker/session.mjs';
import {createLocalBrowserServer} from '../../browser-worker/local-server.mjs';
export async function verifyPanel(browser){
const origins=['http://127.0.0.1:19807'];
let shared;
const manager=createSessionManager({allowExercise:true,allowKeyboard:true,browser:{async openPage(){
 const p=await browser.newPage({viewport:{width:1100,height:800}});shared=p;
 const c=await p.context().newCDPSession(p);
 return {evaluate:e=>p.evaluate(e),send:(m,a)=>c.send(m,a),close:()=>p.close()};
}}});
const origin=origins[0];
const server=createLocalBrowserServer({manager,pairingCode:'a'.repeat(64),origins,port:0});
const local=await server.start();
let web,p;try{
 p=await browser.newPage({viewport:{width:1360,height:900}});
 p.setDefaultTimeout(10000);
 web=createServer((req,res)=>{const r={request:()=>({url:()=>origin+req.url}),fulfill:({contentType,body})=>{res.setHeader('Content-Type',contentType);res.end(body)},abort:()=>res.end()};
  const path=new URL(r.request().url()).pathname;
  if(path==='/')return r.fulfill({contentType:'text/html',body:`<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="/browser-panel.css"><style>:root{--card:white;--panel:#f7f7fa;--line:#ccc;--accent:#327687}body{font:16px system-ui;color:#132f42}</style><script type=module>import {createBrowserPanel} from '/typed/browser-panel.ts';window.panel=createBrowserPanel({});panel.open()</script>`});
  if(path.endsWith('.css'))return r.fulfill({contentType:'text/css',body:readFileSync('public'+path)});
  if(/^\/typed\/[a-z-]+\.ts$/.test(path))return r.fulfill({contentType:'text/javascript',body:stripTypeScriptTypes(readFileSync('public'+path,'utf8').replace('http://127.0.0.1:18787/v1/local',local+'/v1/local'))});
  return r.abort();
 });
 await new Promise(done=>web.listen(19807,'127.0.0.1',done));await p.goto(origin);
 const click=name=>p.getByText(name,{exact:true}).click();
 await click('Yerel motoru bağla');
 await p.locator('input[type=password]').fill('a'.repeat(64));
 await click('Bağlan');
 await p.getByText('Yerel ✓').waitFor();
 await p.locator('summary').click();
 await click('Devir testini başlat');
 // Hafize types "Ankara" in the live tab and waits.
 await p.getByText(/Ankara” yazdı ve göndermeden bekliyor/).waitFor();
 const first=shared,nonce=await shared.evaluate(()=>window.sample.nonce);
 const session=await p.locator('.hz-handoff').getAttribute('data-session');
 await click('Kontrolü devral');
 await p.getByText('Kontrol sende',{exact:true}).waitFor();
 // The owner clicks the field on the live picture and edits with the keyboard.
 const box=await shared.locator('input').boundingBox(),img=await p.locator('.hz-handoff img').boundingBox();
 await p.mouse.click(img.x+(box.x+box.width/2)*img.width/1100,img.y+(box.y+box.height/2)*img.height/800);
 const idle=()=>p.locator('.hz-handoff[data-input-idle="true"]').waitFor();
 await idle();
 const key=async k=>{await p.getByRole('button',{name:'Tuş '+k,exact:true}).click();await idle();};
 await key('End');
 for(let i=0;i<6;i++)await key('Backspace');
 await p.getByLabel('Canlı sayfaya yaz').fill('Eskişehir');
 await click('Yaz');await idle();
 await key('Tab');await key('ArrowDown');
 if(await shared.locator('input').inputValue()!=='Eskişehir'||await shared.locator('select').inputValue()!=='Otel')throw Error('elle düzenleme sayfaya ulaşmadı');
 await click('Hafize’ye geri ver');
 await p.getByText(/Değişikliği gördüm: Eskişehir · Otel/).first().waitFor();
 if(await shared.evaluate(()=>window.sample.count)!==0)throw Error('onaysız gönderim');
 await click('Aramayı onayla');
 await p.getByText('Sonuç başlığı doğrulandı · Eskişehir · Otel').waitFor();
 await p.locator('.hz-handoff img').evaluate(i=>i.decode());
 const sample=await shared.evaluate(()=>window.sample);
 if(shared!==first||sample.nonce!==nonce||sample.count!==1)throw Error('aynı sekme veya tek gönderim doğrulanamadı');
 if(await p.locator('.hz-handoff').getAttribute('data-session')!==session)throw Error('oturum değişti');
 const takeMs=await p.locator('.hz-handoff').getAttribute('data-take-ms');
 // Full view fills the window; the picture keeps its 1100×800 proportions and stays inside it.
 await click('Tam ekran');
 await p.locator('.hz-handoff.hz-handoff-full').waitFor();
 const whole=await p.locator('.hz-handoff').boundingBox(),pic=await p.locator('.hz-handoff img').boundingBox();
 if(Math.abs(whole.width-1360)>2||Math.abs(whole.height-900)>2)throw Error('tam ekran pencereyi kaplamadı: '+JSON.stringify(whole));
 if(Math.abs(pic.width/pic.height-1100/800)>0.02||pic.y+pic.height>900.5)throw Error('tam ekranda resim oranı veya yeri bozuk: '+JSON.stringify(pic));
 // Focus is on the button inside the panel: Esc leaves the full view, not the panel or the session.
 await p.keyboard.press('Escape');
 await p.locator('.hz-handoff:not(.hz-handoff-full)').waitFor();
 if(await p.locator('.hz-handoff').getAttribute('data-session')!==session)throw Error('Esc oturumu kapattı');
 if(await p.getByRole('button',{name:'Tam ekran',exact:true}).getAttribute('aria-pressed')!=='false')throw Error('Esc tam ekrandan çıkmadı');
 await click('Durdur');
 await p.locator('.hz-handoff').waitFor({state:'detached'});
 await shared.waitForEvent('close',{timeout:5000}).catch(()=>{});
 if(!shared.isClosed())throw Error('Durdur sekmeyi kapatmadı');
 return 'Panelde aynı canlı sekme: Hafize Ankara yazdı, elle Eskişehir/Otel, geri verince yeniden okundu, onayla tek arama; tam ekran açıldı, oran korundu, Esc ile kapandı; devir onayı '+takeMs+' ms';
}catch(error){
 const screen=p?await p.locator('body').innerText().catch(()=>''):'';
 throw Error(String(error?.message||error).split('\n')[0]+' · panel: '+screen.replace(/\s+/g,' ').slice(0,400));
}finally{web?.close();await p?.close();await manager.dispose();await server.close()}
}
