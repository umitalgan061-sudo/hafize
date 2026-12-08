import {it,expect,describe} from 'vitest';
import {imagePoint,remoteBrowserTarget,validRemoteFrame,remoteOpenRetryDelay} from './remote-browser-viewport.ts';
describe('remote browser viewport',()=>{
 it('maps CSS-scaled coordinates to the remote screen and rejects outside pointer',()=>{
  const rect={left:20,top:10,width:550,height:400};
  expect(imagePoint(rect,295,210)).toEqual({x:550,y:400});
  expect(imagePoint(rect,19,10)).toBeNull();expect(imagePoint(rect,570,10)).toBeNull();
  expect(imagePoint({...rect,width:0},20,10)).toBeNull();
 });
 it('accepts only scoped JPEG frames and exact target',()=>{
  const f={mode:'remote-interactive',id:'12345678-1234-1234-1234-123456789012',url:'https://kentrehberi.ankara.bel.tr/',width:1100,height:800,seq:1,image:'/9j/AAAA'};
  expect(validRemoteFrame(f)).toBe(true);
  expect(validRemoteFrame({...f,image:'<svg>'})).toBe(false);
  expect(validRemoteFrame({...f,url:'https://evil.org/'})).toBe(false);
  expect(remoteBrowserTarget('https://kentrehberi.ankara.bel.tr.evil.com/')).toBe(false);
 });
});

it('retries only transient opens with a bounded delay, not cross-owner occupancy or denied URLs',()=>{
 expect([0,1,2,3,4].map(i=>remoteOpenRetryDelay('BROWSER_STARTING',i))).toEqual([1500,3000,5000,8000,null]);
 expect(remoteOpenRetryDelay('BROWSER_OCCUPIED',0)).toBeNull();
 expect(remoteOpenRetryDelay('BROWSER_TARGET_NOT_ALLOWED',0)).toBeNull();
 expect(remoteOpenRetryDelay('BROWSER_WORKER_UNREACHABLE',0)).toBe(1500);
});
