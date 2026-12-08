import {it,expect} from 'vitest';
import {createHeadlessBrowser,findBrowser} from './headless-browser.ts';
import {createEgressProxy} from '../browser-worker/egress.mjs';

it.skipIf(!findBrowser())('runs actual isolated Chromium with reduced scale, pointer input, JPEG capture and context recovery',async()=>{
 const proxy=createEgressProxy();
 const address=await proxy.start();
 const browser=createHeadlessBrowser({idleMs:15000,isolatedProxy:address});
 let first:Awaited<ReturnType<typeof browser.openPage>>|undefined;
 let second:Awaited<ReturnType<typeof browser.openPage>>|undefined;
 try{
  first=await browser.openPage({guardNetwork:true,width:1100,height:800});
  await first.evaluate("document.body.innerHTML='<button style=\"position:absolute;left:10px;top:10px;width:150px;height:100px\">Test map control</button>'; window.__clicks=0; document.querySelector('button').addEventListener('click',()=>window.__clicks++); true");
  expect(await first.evaluate('({width:innerWidth,height:innerHeight})')).toEqual({width:1100,height:800});
  await first.send('Input.dispatchMouseEvent',{type:'mousePressed',x:40,y:40,button:'left',buttons:1,clickCount:1});
  await first.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:40,y:40,button:'left',buttons:0,clickCount:1});
  expect(await first.evaluate('window.__clicks')).toBe(1);
  const shot=await first.send('Page.captureScreenshot',{format:'jpeg',quality:70,captureBeyondViewport:false});
  expect(String(shot.data)).toMatch(/^\/9j\//);
  browser.shutdown();
  await expect(first.evaluate('document.title')).rejects.toThrow();
  second=await browser.openPage({guardNetwork:true,width:1100,height:800});
  await first.close();
  expect(await second.evaluate('typeof window.__clicks')).toBe('undefined');
  expect(await second.evaluate('1+1')).toBe(2);
 }finally{await second?.close();await first?.close();browser.shutdown();proxy.close();}
},60000);
