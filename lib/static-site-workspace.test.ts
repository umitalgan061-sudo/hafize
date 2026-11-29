import {describe,it,expect} from 'vitest';
import {staticSiteRepositories,staticSitePathAllowed,staticSiteScopeInstruction} from './static-site-workspace.ts';
describe('dedicated static site scopes',()=>{
 it('explicitly opts in only dedicated owner repositories, deduplicates and rejects existing projects',()=>{
  expect(staticSiteRepositories('UMITALGAN061-SUDO/site-dental, umitalgan061-sudo/site-dental, umitalgan061-sudo/dis-hekimi-muayenehane,umitalgan061-sudo/hafize,umitalgan061-sudo/hafize-siteler,umitalgan061-sudo/retake,other/site-dental,*')).toEqual(['umitalgan061-sudo/site-dental','umitalgan061-sudo/dis-hekimi-muayenehane']);
  expect(staticSiteRepositories(undefined)).toEqual([]);
 });
 it('limits edits to static public files',()=>{
  for(const p of ['public/index.html','public/assets/style.css','public/js/app.mjs','public/robots.txt','public/sitemap.xml','public/manifest.webmanifest','public/assets/logo.svg'])expect(staticSitePathAllowed(p)).toBe(true);
  for(const p of ['firebase.json','.github/workflows/deploy.yml','public/../firebase.json','public//x.js','public/.env','public/config/token.json','public/package.json','public/server.ts','public/a.php','public\\a.js','public/%2e%2e/a.js','public/.hidden/a.js','publicity/index.html'])expect(staticSitePathAllowed(p)).toBe(false);
 });
 it('does not present configuration as provider provisioning or publication',()=>{
  expect(staticSiteScopeInstruction([])).toContain('yapılandırılmış bağımsız site deposu yok');
  expect(staticSiteScopeInstruction(['umitalgan061-sudo/site-dental'])).toContain('umitalgan061-sudo/site-dental');
  expect(staticSiteScopeInstruction([])).toContain('canlı URL iddia etme');
 });
});
