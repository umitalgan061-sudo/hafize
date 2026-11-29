import {describe,it,expect} from 'vitest';
import {auditStaticSite} from './static-site-audit.ts';
const asset=(path:string,text:string)=>({path:'public/'+path,bytes:Buffer.from(text)});
const page=(body:string)=>'<!doctype html><html lang="tr"><head><title>Muayenehane</title><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="Tanıtım"><link rel="stylesheet" href="/style.css"></head><body><h1>Muayenehane</h1>'+body+'</body></html>';
describe('static site audit',()=>{
 it('checks source references and metadata without fetching external content',()=>{
  const result=auditStaticSite([asset('index.html',page('<a href="#iletisim">İletişim</a><section id="iletisim"><img src="logo.svg" alt="Logo"></section><a href="https://example.com">Site</a>')),asset('style.css','body{background:url(logo.svg)}'),asset('logo.svg','<svg/>')]);
  expect(result).toMatchObject({staticAuditPassed:true,errorCount:0,warningCount:0,browserTested:false,legalComplianceVerified:false,externalLinksChecked:false});
 });
 it('reports broken anchors and files, missing metadata, alt text and privacy review',()=>{
  const result=auditStaticSite([asset('index.html','<html><a href="#none">x</a><img src="missing.svg"><div id="x"></div><div id="x"></div><form></form></html>')]);
  expect(result.issues.map(x=>x.code)).toEqual(expect.arrayContaining(['DOCTYPE_MISSING','TITLE_MISSING','HTML_LANG_MISSING','RESPONSIVE_VIEWPORT_MISSING','META_DESCRIPTION_MISSING','IMAGE_ALT_MISSING','DUPLICATE_ID','LOCAL_RESOURCE_MISSING','LOCAL_ANCHOR_MISSING','FORM_PRIVACY_REVIEW']));
 });
 it('does not execute script or interpret commented markup and never returns credential contents',()=>{
  const result=auditStaticSite([asset('index.html',page('<!-- <img src="no.svg"> --><script>const tag = "<img src=bad.svg>";</script>')),asset('style.css',''),asset('config.js','const api_key = "mock-private-value";')]);
  expect(result.issues.map(x=>x.code)).toEqual(['POSSIBLE_PLAINTEXT_CREDENTIAL']);
  expect(JSON.stringify(result)).not.toContain('mock-private-value');
 });
 it('reports missing index and invalid UTF8 as errors and bounds issue detail',()=>{
  const result=auditStaticSite([{path:'public/bad.html',bytes:Buffer.from([0xff])}]);
  expect(result.errorCount).toBe(2);
  const many=auditStaticSite([asset('index.html',page('<img src="missing.svg">'.repeat(200)))]);
  expect(many.issues.length).toBe(150);expect(many.truncated).toBe(true);
 });
});
