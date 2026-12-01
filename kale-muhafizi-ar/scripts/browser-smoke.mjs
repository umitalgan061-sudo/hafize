import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {preview} from 'vite';
const server=await preview({preview:{host:'127.0.0.1',port:4173,strictPort:true}});
let browser;
try{
  browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,permissions:['camera']});
  const page=await context.newPage();const errors=[];const failed=[];const external=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('requestfailed',r=>{if(r.url().includes('/mediapipe-hands/'))failed.push(r.url());});
  page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith('http://127.0.0.1:4173/'))external.push(r.url());});
  await page.goto('http://127.0.0.1:4173/');
  await page.waitForFunction(()=>window.game?.gameState==='permission',{},{timeout:30000});
  await page.locator('#practice-btn').click();
  await page.waitForFunction(()=>window.game?.gameState==='playing'&&window.game.enemyManager.spawned>=1);
  assert.equal(await page.locator('#hud').isVisible(),true);
  await page.locator('#game-menu-btn').click();
  await page.waitForFunction(()=>window.game.gameState==='permission');
  await page.locator('#camera-allow-btn').click();
  await page.waitForFunction(()=>window.game.gameState==='calibrating'&&window.game.arManager.videoElement.videoWidth>0,{},{timeout:30000});
  for(const [x,y] of [[.12,.32],[.85,.32],[.94,.78],[.06,.78]])await page.touchscreen.tap(x*390,y*844);
  await page.waitForFunction(()=>window.game.gameState==='playing'&&window.game.surfaceTracker.isCalibrated);
  await page.waitForFunction(()=>window.game.enemyManager.spawned>=1);
  assert.ok(await page.evaluate(()=>window.game.arManager.stream.getVideoTracks().some(t=>t.readyState==='live')));
  // Fake camera proves lifecycle, not real hand landmark accuracy. Wait until the local model processed a frame.
  await page.waitForFunction(()=>window.game.handTracker.lastFrame>0&&!window.game.handTracker.busy&&window.game.handTracker.tracking,{},{timeout:30000});
  await page.locator('#game-menu-btn').click();
  assert.equal(await page.evaluate(()=>window.game.arManager.stream),null);
  assert.equal(await page.evaluate(()=>window.game.handTracker.tracking),false);
  assert.deepEqual(failed,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('AR_BROWSER_SMOKE_PASS: mobile viewport, fake camera, four-corner calibration, local hand model, practice and cleanup');
}finally{await browser?.close();await new Promise(resolve=>server.httpServer.close(resolve));}
