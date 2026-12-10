import {describe,it,expect} from 'vitest';
import {browserChatContext,refersToBrowser,withBrowserChatContext} from './browser-chat-context.ts';
const origin='https://hafize-free.onrender.com';
const target='https://afetrisk.ankara.bel.tr/index.html';
const question='Tarayıcında bütün katmanları açıp, hangilerinin açılmadığının bana listesini hazırla';
describe('active browser chat grounding',()=>{
 it('grounds the reported GIS command without mutating stored messages',()=>{
  const context=browserChatContext(target,origin,'embedded');
  const rows=[{role:'assistant',content:'Önceki cevap'},{role:'user',content:question}];
  const result=withBrowserChatContext(rows,context);
  expect(result[1].content).toContain(target);
  expect(result[1].content).toContain('kanıtsız listeleme');
  expect(result[1].content).toContain('yeniden adres isteme');
  expect(rows[1].content).toBe(question);
  expect(result[0]).toBe(rows[0]);
 });
 it('does not expose credentials, query, fragment, arbitrary token paths or local addresses',()=>{
  expect(browserChatContext(target+'?key=secret#private',origin,'embedded')?.address).toBe(target);
  expect(browserChatContext('https://example.com/session/secret',origin,'remote')?.address).toBe('https://example.com/');
  expect(browserChatContext('https://u:p@example.com',origin,'embedded')).toBeNull();
  expect(browserChatContext('https://127.0.0.1',origin,'embedded')).toBeNull();
  expect(browserChatContext(origin,origin,'embedded')).toBeNull();
 });
 it.each(['Merhaba','Hafize kodlarını geliştir','Tarayıcında https://example.org aç','Katmanlı mimari nedir','> bu sayfayı incele'])('does not attach to %s',q=>expect(refersToBrowser(q)).toBe(false));
 it.each(['Bu sayfayı incele','Haritadaki katmanları listele','Açılmayan katmanları kontrol et','Aktif sekmeyi incele','Tarayıcında bütün katmanları aç'])('recognizes %s',q=>expect(refersToBrowser(q)).toBe(true));
 it('does not attach to closed panel or older turns',()=>{
  const rows=[{role:'user',content:question}];
  expect(withBrowserChatContext(rows,null)).toEqual(rows);
  const complete=[...rows,{role:'assistant',content:'yanıt'}];
  expect(withBrowserChatContext(complete,browserChatContext(target,origin,'embedded'))).toEqual(complete);
 });
});
