import {randomUUID} from 'node:crypto';
import {WIDTH,HEIGHT,IDLE_MS,SESSION_MS,targetUrl,inputAction,validScope,validId} from './policy.mjs';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fail(code,status){return Object.assign(new Error(code),{code,status});}
export function createSessionManager({browser,now=Date.now,pause=wait}){
 let session=null,busy=false;
 async function dispose(){const old=session;session=null;if(old)await old.page.close().catch(()=>{});}
 function expired(s){return now()-s.last> IDLE_MS||now()-s.started>SESSION_MS;}
 async function reap(){if(!busy&&session&&expired(session)){busy=true;try{await dispose();}finally{busy=false;}}}
 async function capture(s){
  const url=targetUrl(await s.page.evaluate('location.href'));
  if(!url){await dispose();throw fail('BROWSER_TARGET_CHANGED',403);}
  const shot=await s.page.send('Page.captureScreenshot',{format:'jpeg',quality:76,captureBeyondViewport:false});
  if(typeof shot.data!=='string'||shot.data.length>2000000||!/^\/9j\/[A-Za-z0-9+/=]+$/.test(shot.data))throw fail('BROWSER_FRAME_INVALID',502);
  s.last=now();s.seq++;
  return {id:s.id,url,width:WIDTH,height:HEIGHT,seq:s.seq,image:shot.data,mode:'remote-interactive'};
 }
 async function input(s,action){
  const a=inputAction(action);if(!a)throw fail('BROWSER_INPUT_INVALID',400);
  const send=(type,params)=>s.page.send('Input.dispatchMouseEvent',{type,...params});
  if(a.kind==='wheel'){await send('mouseWheel',{x:a.x,y:a.y,deltaX:0,deltaY:a.delta});}
  else{
   await send('mousePressed',{x:a.x,y:a.y,button:'left',buttons:1,clickCount:1});
   try{
    if(a.kind==='drag')for(let i=1;i<=6;i++)await send('mouseMoved',{x:a.x+(a.toX-a.x)*i/6,y:a.y+(a.toY-a.y)*i/6,button:'left',buttons:1});
   }finally{await send('mouseReleased',{x:a.kind==='drag'?a.toX:a.x,y:a.kind==='drag'?a.toY:a.y,button:'left',buttons:0,clickCount:1}).catch(()=>{});}
  }
  await pause(450);
 }
 async function execute(scope,body){
  if(!validScope(scope)||!body||typeof body!=='object'||Array.isArray(body))throw fail('BROWSER_REQUEST_INVALID',400);
  const op=body.op,keys=Object.keys(body);
  const expected=op==='open'?['op','url']:op==='input'?['op','id','action']:['op','id'];
  if(!['open','frame','input','close'].includes(op)||keys.length!==expected.length||expected.some(k=>!Object.hasOwn(body,k)))throw fail('BROWSER_REQUEST_INVALID',400);
  if(busy)throw fail('BROWSER_BUSY',429);busy=true;
  try{
   if(session&&expired(session))await dispose();
   if(op==='open'){
    const url=targetUrl(body.url);if(!url)throw fail('BROWSER_TARGET_NOT_ALLOWED',403);
    if(session&&session.scope!==scope)throw fail('BROWSER_BUSY',429);
    if(session)await dispose();
    const page=await browser.openPage({guardNetwork:true,width:WIDTH,height:HEIGHT});
    session={id:randomUUID(),scope,page,started:now(),last:now(),seq:0};
    try{
     await page.send('Page.setDownloadBehavior',{behavior:'deny'}).catch(()=>{});
     const load=page.waitForLoad(12000);
     const nav=await page.send('Page.navigate',{url});
     if(nav.errorText)throw fail('BROWSER_NAVIGATION_FAILED',502);
     await load;await pause(800);
     return await capture(session);
    }catch(error){await dispose();throw error;}
   }
   if(!validId(body.id)||!session||session.id!==body.id||session.scope!==scope)throw fail('BROWSER_SESSION_EXPIRED',404);
   if(op==='close'){await dispose();return {closed:true};}
   if(op==='input')await input(session,body.action);
   return await capture(session);
  }finally{busy=false;}
 }
 return {execute,reap,dispose};
}
