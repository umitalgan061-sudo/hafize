/** Verify the actual isolated local browser before claiming readiness.
 * The page is an offline, synthetic document; no credentials or remote URL. */
export async function verifyLocalBrowser(browser){
 let page;
 try{
  page=await browser.openPage({guardNetwork:true,width:1100,height:800});
  const viewport=await page.evaluate('({width:innerWidth,height:innerHeight})');
  if(viewport?.width!==1100||viewport?.height!==800)throw Error('LOCAL_VIEWPORT_INVALID');
  await page.evaluate("document.body.innerHTML='<button style=\"position:absolute;left:10px;top:10px;width:100px;height:80px\">Test</button>';window.__hafizeLocalClicks=0;document.querySelector('button').addEventListener('click',()=>window.__hafizeLocalClicks++);true");
  await page.send('Input.dispatchMouseEvent',{type:'mousePressed',x:30,y:30,button:'left',buttons:1,clickCount:1});
  await page.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:30,y:30,button:'left',buttons:0,clickCount:1});
  if(await page.evaluate('window.__hafizeLocalClicks')!==1)throw Error('LOCAL_INPUT_INVALID');
  const image=await page.send('Page.captureScreenshot',{format:'jpeg',quality:65,captureBeyondViewport:false});
  if(typeof image.data!=='string'||image.data.length>2000000||!/^\/9j\/[A-Za-z0-9+/=]+$/.test(image.data))throw Error('LOCAL_SCREENSHOT_INVALID');
  return {ok:true,viewport:true,input:true,screenshot:true};
 }finally{await page?.close().catch(()=>{});browser.shutdown();}
}
