import {describe,it,expect,vi} from 'vitest';
import {verifyLocalBrowser} from '../browser-worker/local-smoke.mjs';
function fake({width=1100,clicks=1,data='/9j/AAAA'}={}){
 const page={evaluate:vi.fn(async(s:string)=>s.includes('innerWidth')?{width,height:800}:s==='window.__hafizeLocalClicks'?clicks:true),send:vi.fn(async(method:string)=>method==='Page.captureScreenshot'?{data}:{}),close:vi.fn(async()=>{})};
 const browser={openPage:vi.fn(async()=>page),shutdown:vi.fn()};
 return {page,browser};
}
describe('local companion startup readiness',()=>{
 it('verifies viewport, actual input result and screenshot before readiness, then cleans up',async()=>{
  const f=fake();
  await expect(verifyLocalBrowser(f.browser)).resolves.toEqual({ok:true,viewport:true,input:true,screenshot:true});
  expect(f.page.send).toHaveBeenCalledWith('Input.dispatchMouseEvent',expect.objectContaining({type:'mouseReleased'}));
  expect(f.page.close).toHaveBeenCalledOnce();expect(f.browser.shutdown).toHaveBeenCalledOnce();
 });
 it.each([{width:100},{clicks:0},{data:'bad'}])('fails closed and cleans up on incorrect result %j',async(options)=>{
  const f=fake(options);
  await expect(verifyLocalBrowser(f.browser)).rejects.toThrow();
  expect(f.page.close).toHaveBeenCalledOnce();expect(f.browser.shutdown).toHaveBeenCalledOnce();
 });
 it('shuts down even if no page was created',async()=>{
  const browser={openPage:vi.fn(async()=>{throw Error('launch failed');}),shutdown:vi.fn()};
  await expect(verifyLocalBrowser(browser)).rejects.toThrow('launch failed');expect(browser.shutdown).toHaveBeenCalledOnce();
 });
});
