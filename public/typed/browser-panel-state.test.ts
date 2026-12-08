import {describe,it,expect} from 'vitest';
import {embeddedBrowserUrl,startBrowserHistory,visitBrowserHistory,stepBrowserHistory,browserAddress,MAX_BROWSER_HISTORY,externalBrowserRequested} from './browser-panel-state.ts';
import {explicitBrowserOpen} from './browser-open.ts';
const origin='https://hafize-free.onrender.com';
const kent='https://kentrehberi.ankara.bel.tr/';
describe('embedded browser policy',()=>{
 it('accepts public HTTPS host and keeps map fragments',()=>{
  expect(embeddedBrowserUrl(kent,origin)).toBe(kent);
  expect(embeddedBrowserUrl(kent+'#map=12',origin)).toBe(kent+'#map=12');
 });
 it.each(['http://example.com','javascript:alert(1)','data:text/html,a','file:///etc/passwd','https://localhost','https://127.0.0.1','https://0x7f000001','https://[::1]','https://router.local','https://server.internal','https://example.com:444','https://user:pass@example.com','https://hafize-ua.web.app','https://hafize-free.onrender.com','https://example.com/ x','https://example.com\\@evil.com','https://example.com./'])('rejects unsafe or unsupported address %s',url=>expect(embeddedBrowserUrl(url,origin)).toBeNull());
 it('does not confuse explicit separate tabs with internal requests',()=>{
  expect(externalBrowserRequested('Sadece tarayıcında aç; '+kent)).toBe(false);
  expect(externalBrowserRequested('Yeni sekmede aç '+kent)).toBe(true);
  expect(explicitBrowserOpen("Hafize'nin içinde aç "+kent)).toBe(kent);
  expect(explicitBrowserOpen('Kendi içerisinde aç '+kent)).toBe(kent);
  expect(explicitBrowserOpen('Tarayıcını aç '+kent)).toBe(kent);
  expect(explicitBrowserOpen('Bu linki kendi tarayıcında aç '+kent)).toBe(kent);
  expect(explicitBrowserOpen('Bu siteyi araştır '+kent)).toBeNull();
 });
});
describe('bounded explicit navigation history',()=>{
 it('moves backward and forward and discards the forward branch after a new address',()=>{
  const a=startBrowserHistory(kent),b=visitBrowserHistory(a,'https://example.com/'),c=stepBrowserHistory(b,-1);
  expect(browserAddress(c)).toBe(kent);
  expect(browserAddress(stepBrowserHistory(c,1))).toBe('https://example.com/');
  const next=visitBrowserHistory(c,'https://example.org/');
  expect(next.entries).toEqual([kent,'https://example.org/']);
  expect(stepBrowserHistory(next,1)).toBe(next);
  expect(visitBrowserHistory(next,'https://example.org/')).toBe(next);
 });
 it('never grows beyond the history cap',()=>{
  let h=startBrowserHistory(kent);
  for(let i=0;i<100;i++)h=visitBrowserHistory(h,'https://example.org/'+i);
  expect(h.entries).toHaveLength(MAX_BROWSER_HISTORY);
  expect(browserAddress(h)).toBe('https://example.org/99');
 });
});
