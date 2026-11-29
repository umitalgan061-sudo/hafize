import {describe,it,expect} from 'vitest';
import {parseStaticPreviewCommand,formatStaticPreviewResult} from './static-preview-command.ts';
const repo='umitalgan061-sudo/dis-hekimi-muayenehane',sha='a'.repeat(40);
describe('static preview owner command',()=>{
 it('requires exact repository, full SHA and explicit public acknowledgment',()=>{
  expect(parseStaticPreviewCommand('/site-preview '+repo+' '+sha+' PUBLIC')).toEqual({repository:repo,sha});
  for(const x of ['/site-preview '+repo+' '+sha,'/site-preview '+repo+' main PUBLIC','/site-preview umitalgan061-sudo/hafize '+sha+' PUBLIC','/site-preview other/site '+sha+' PUBLIC','say /site-preview '+repo+' '+sha+' PUBLIC','/site-preview '+repo+' '+sha+' PUBLIC\nextra'])expect(parseStaticPreviewCommand(x)).toBeNull();
 });
 it('distinguishes accepted release from CDN evidence and production',()=>{
  expect(formatStaticPreviewResult({previewUrl:'https://example.web.app',sha,markerVerified:false,expiresAt:null})).toContain('henüz doğrulanmadı');
  expect(formatStaticPreviewResult({previewUrl:'https://example.web.app',sha,markerVerified:true,expiresAt:null,recoveredExisting:true})).toContain('mevcut yayından doğrulandı');
 });
});
