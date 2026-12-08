import {parsePublicUrl} from './web-tools.ts';
import type {HeadlessBrowser} from './headless-browser.ts';
const MAX_SCREENSHOT_BYTES=4*1024*1024;
const DEFAULT_HOST='kentrehberi.ankara.bel.tr';
export class BrowserPreviewError extends Error {
  readonly code:string;
  readonly status:number;
  constructor(code:string,status:number){super(code);this.code=code;this.status=status;}
}
export function previewHosts(config:unknown):ReadonlySet<string>{
  const hosts=new Set([DEFAULT_HOST]);
  if(typeof config==='string'){
    for(const host of config.toLowerCase().split(',').map(s=>s.trim()).slice(0,30)){
      if(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)&&!host.endsWith('.local')&&!host.endsWith('.internal'))hosts.add(host);
    }
  }
  return hosts;
}
export function validatePreviewUrl(value:unknown,hosts:ReadonlySet<string>):URL{
  if(typeof value!=='string'||value.length>2048)throw new BrowserPreviewError('BROWSER_PREVIEW_URL_INVALID',400);
  const url=parsePublicUrl(value);
  if(url.protocol!=='https:'||!hosts.has(url.hostname.toLowerCase()))throw new BrowserPreviewError('BROWSER_PREVIEW_HOST_NOT_ALLOWED',403);
  return url;
}
/** An owner-requested ephemeral snapshot. No exposed CDP, click/type execution
 * or screenshot persistence. One global slot limits free-instance resource use. */
export function createBrowserPreview({browser,hosts=previewHosts(undefined),now=Date.now}:{browser:Pick<HeadlessBrowser,'available'|'openPage'>;hosts?:ReadonlySet<string>;now?:()=>number}){
  let active=false,lastStart=-Infinity;
  async function capture(value:unknown){
    const target=validatePreviewUrl(value,hosts);
    if(!browser.available)throw new BrowserPreviewError('BROWSER_PREVIEW_UNAVAILABLE',503);
    if(active||now()-lastStart<5000)throw new BrowserPreviewError('BROWSER_PREVIEW_BUSY',429);
    active=true;lastStart=now();
    let page:Awaited<ReturnType<HeadlessBrowser['openPage']>>|undefined;
    try{
      page=await browser.openPage({guardNetwork:true,width:1024,height:768});
      const load=page.waitForLoad(12000);
      const navigation=await page.send('Page.navigate',{url:target.href}) as {errorText?:string};
      if(navigation.errorText)throw new BrowserPreviewError('BROWSER_PREVIEW_NAVIGATION_FAILED',502);
      const loadEventObserved=await load;
      const finalUrl=await page.evaluate<string>('location.href');
      validatePreviewUrl(finalUrl,hosts);
      const screenshot=await page.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false}) as {data?:string};
      if(typeof screenshot.data!=='string'||screenshot.data.length>Math.ceil(MAX_SCREENSHOT_BYTES*4/3)+4)throw new BrowserPreviewError('BROWSER_PREVIEW_IMAGE_INVALID',502);
      const bytes=Buffer.from(screenshot.data,'base64');
      if(bytes.length<24||bytes.length>MAX_SCREENSHOT_BYTES||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new BrowserPreviewError('BROWSER_PREVIEW_IMAGE_INVALID',502);
      return {mode:'background_snapshot' as const,interactive:false,loadEventObserved,screenshotData:bytes.toString('base64')};
    }catch(error){
      if(error instanceof BrowserPreviewError)throw error;
      throw new BrowserPreviewError('BROWSER_PREVIEW_FAILED',502);
    }finally{
      try{await page?.close();}finally{active=false;}
    }
  }
  return Object.freeze({capture});
}
