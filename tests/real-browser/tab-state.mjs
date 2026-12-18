// The cloud worker's rested tab keeps its scroll position and plain-text drafts.
// This runs the worker's own read and restore expressions in a real Chromium on a
// local fixture page: a search box and a note keep their drafts; a password form,
// a card field, an identity field and an email field keep nothing.
import {READ_TAB_STATE,restoreTabState,tabState} from '../../browser-worker/session.mjs';

const FORM=`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Taslak</title></head><body>
<input id="ara" type="search">
<textarea name="not"></textarea>
<input id="kart" autocomplete="cc-number">
<input id="tckn" placeholder="TC kimlik no">
<input id="eposta" type="email">
<form><input id="kullanici" type="text"><input type="password" id="sifre"></form>
<div style="height:4000px"></div></body></html>`;

export async function verifyTabState(browser,hafizePage){
 const context=await browser.newContext({locale:'tr-TR'});
 try{
  await context.route('**/*',route=>route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:FORM}));
  const page=await context.newPage();
  await page.goto('https://fixtures.hafize.test/taslak',{waitUntil:'load'});
  await page.fill('#ara','dizüstü bilgisayar');
  await page.fill('textarea[name=not]','karşılaştırma notu');
  await page.fill('#kart','4111111111111111');
  await page.fill('#tckn','12345678901');
  await page.fill('#eposta','biri@example.com');
  await page.fill('#kullanici','umit');
  await page.fill('#sifre','gizli-parola');
  await page.evaluate(()=>scrollTo(0,1200));
  const session=await hafizePage(page);
  const state=tabState(await session.evaluate(READ_TAB_STATE));
  const keys=(state?.fields||[]).map(f=>f[0]).sort().join(',');
  if(keys!=='#ara,@not')throw new Error('yalnız güvenli alanlar okunmalıydı: '+keys);
  if(state.y<1100)throw new Error('kaydırma konumu okunamadı: '+state.y);
  // The tab rests and reopens on a fresh page, as the cloud worker does.
  await page.goto('https://fixtures.hafize.test/taslak?yeni=1',{waitUntil:'load'});
  const fresh=await hafizePage(page);
  await fresh.evaluate(restoreTabState(state));
  const back=await page.evaluate(()=>({ara:document.getElementById('ara').value,not:document.querySelector('textarea').value,kart:document.getElementById('kart').value,sifre:document.getElementById('sifre').value,y:Math.round(scrollY)}));
  if(back.ara!=='dizüstü bilgisayar'||back.not!=='karşılaştırma notu')throw new Error('taslaklar geri gelmedi');
  if(back.kart||back.sifre)throw new Error('hassas alan geri yazıldı');
  if(Math.abs(back.y-state.y)>2)throw new Error('kaydırma konumu geri gelmedi: '+back.y);
  // A page that fills a field itself keeps its own value.
  await page.goto('https://fixtures.hafize.test/taslak?yeni=2',{waitUntil:'load'});
  await page.fill('#ara','sayfanın değeri');
  await (await hafizePage(page)).evaluate(restoreTabState(state));
  if(await page.inputValue('#ara')!=='sayfanın değeri')throw new Error('sayfanın kendi değeri ezildi');
  return 'arama ve not taslağı ile kaydırma geri geldi; parola formu, kart, kimlik ve e-posta okunmadı';
 }finally{await context.close();}
}
