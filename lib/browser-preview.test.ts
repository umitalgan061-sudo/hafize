import {describe,it,expect,vi} from 'vitest';
import {createBrowserPreview,previewHosts,validatePreviewUrl} from './browser-preview.ts';
import type {HeadlessBrowser,PageSession} from './headless-browser.ts';
const target='https://kentrehberi.ankara.bel.tr/';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X+XcAAAAASUVORK5CYII=','base64');
function fake({finalUrl=target,data=png.toString('base64'),navigationError=false,load=true}:{finalUrl?:string;data?:string;navigationError?:boolean;load?:boolean}={}){
 const close=vi.fn(async()=>{});
 const send=vi.fn(async(method:string)=>method==='Page.navigate'?(navigationError?{errorText:'failed'}:{}):{data});
 const page={close,send,waitForLoad:vi.fn(async()=>load),evaluate:vi.fn(async()=>finalUrl)} as unknown as PageSession;
 const browser={available:true,openPage:vi.fn(async()=>page)} satisfies Pick<HeadlessBrowser,'available'|'openPage'>;
 return {browser,close,send};
}
describe('ephemeral owner preview',()=>{
 it('accepts only configured HTTPS hosts and rejects credentials, loopback and arbitrary sites',()=>{
  const hosts=previewHosts('example.com, bad host, private.local');
  expect(validatePreviewUrl(target,hosts).href).toBe(target);
  expect(validatePreviewUrl('https://example.com/',hosts).hostname).toBe('example.com');
  for(const url of ['http://example.com/','https://127.0.0.1/','https://evil.org/','https://user:pass@example.com/','https://private.local/'])expect(()=>validatePreviewUrl(url,hosts)).toThrow();
 });
 it('returns only ephemeral PNG data and truthful snapshot metadata',async()=>{
  const f=fake({load:false});
  const result=await createBrowserPreview({browser:f.browser}).capture(target);
  expect(result).toEqual({mode:'background_snapshot',interactive:false,loadEventObserved:false,screenshotData:png.toString('base64')});
  expect(f.browser.openPage).toHaveBeenCalledWith({guardNetwork:true,width:1024,height:768});
  expect(f.close).toHaveBeenCalledOnce();
 });
 it('bounds concurrent operations and releases the slot after failure',async()=>{
  let time=0;
  const f=fake({navigationError:true});
  const service=createBrowserPreview({browser:f.browser,now:()=>time});
  const first=service.capture(target);
  await expect(service.capture(target)).rejects.toMatchObject({code:'BROWSER_PREVIEW_BUSY'});
  await expect(first).rejects.toMatchObject({code:'BROWSER_PREVIEW_NAVIGATION_FAILED'});
  expect(f.close).toHaveBeenCalledOnce();
  time=6000;
  await expect(service.capture(target)).rejects.toMatchObject({code:'BROWSER_PREVIEW_NAVIGATION_FAILED'});
  expect(f.close).toHaveBeenCalledTimes(2);
 });
 it('closes on an unexpected redirect and never returns its image',async()=>{
  const f=fake({finalUrl:'https://other.example/'});
  await expect(createBrowserPreview({browser:f.browser}).capture(target)).rejects.toMatchObject({code:'BROWSER_PREVIEW_HOST_NOT_ALLOWED'});
  expect(f.send).not.toHaveBeenCalledWith('Page.captureScreenshot',expect.anything());
  expect(f.close).toHaveBeenCalledOnce();
 });
 it('rejects invalid image bytes and unavailable browser without claiming success',async()=>{
  const f=fake({data:'bm90LWEtcG5n'});
  await expect(createBrowserPreview({browser:f.browser}).capture(target)).rejects.toMatchObject({code:'BROWSER_PREVIEW_IMAGE_INVALID'});
  expect(f.close).toHaveBeenCalledOnce();
  await expect(createBrowserPreview({browser:{available:false,openPage:f.browser.openPage}}).capture(target)).rejects.toMatchObject({code:'BROWSER_PREVIEW_UNAVAILABLE'});
 });
});
