import {describe,it,expect} from 'vitest';
import {parseStaticPreviewCommand,formatStaticPreviewResult,parseStaticSetupCommand,parseStaticRepoCommand} from './static-preview-command.ts';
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

it('distinguishes read-only readiness from explicitly requested site creation',()=>{
 expect(parseStaticSetupCommand('/site-status '+repo)).toEqual({repository:repo,create:false});
 expect(parseStaticSetupCommand('/site-create '+repo+' CREATE')).toEqual({repository:repo,create:true});
 for(const command of ['/site-create '+repo,'/site-status '+repo+' CREATE','/site-create umitalgan061-sudo/hafize CREATE','/site-create '+repo+' CREATE extra'])expect(parseStaticSetupCommand(command)).toBeNull();
});

it('requires explicit dedicated private repo creation command',()=>{
 expect(parseStaticRepoCommand('/site-repo '+repo+' CREATE')).toEqual({repository:repo});
 for(const x of ['/site-repo '+repo,'/site-repo umitalgan061-sudo/hafize CREATE','/site-repo other/site-test CREATE','/site-repo '+repo+' CREATE PUBLIC'])expect(parseStaticRepoCommand(x)).toBeNull();
});
