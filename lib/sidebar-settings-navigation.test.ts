import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {resolveAdminMenu} from '../public/typed/admin-menu-policy.ts';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
describe('sidebar settings destinations',()=>{
  const index=read('public/index.html');
  const settings=read('public/typed/legacy/settings-workspace.ts');
  const auth=read('public/typed/auth.ts');
  const sidebar=index.slice(index.indexOf('<aside class="sidebar"'),index.indexOf('</aside>'));
  it.each(['/privacy.html','/terms.html','/file-analysis.html','/task-plan.html','https://weight-space06.web.app/lab.html','/studio.html'])('moves %s to settings',href=>{
    expect(sidebar).not.toContain('href="'+href+'"');
    expect(settings).toContain("'"+href+"'");
  });
  it('keeps the admin entry hidden until server verification and preserves navigation indices',()=>{
    expect(sidebar).toMatch(/id="accountAdminLink"[^>]*href="\/admin\.html"[^>]*hidden/);
    expect(sidebar.match(/class="nav-item(?: active)?"/g)).toHaveLength(4);
    expect(sidebar.indexOf('id="newChatBtn"')).toBeLessThan(sidebar.indexOf('id="accountAdminLink"'));
    expect(sidebar.indexOf('id="accountAdminLink"')).toBeLessThan(sidebar.indexOf('<nav class="nav-list"'));
    expect(settings).not.toContain('settingsAdminLink');
    expect(auth).toContain("adminMenuState==='authorized'");
    expect(auth).toContain("resolveAdminMenu(payload)");
  });
});

describe('settings account recovery',()=>{
  const auth=read('public/typed/auth.ts');
  const settings=read('public/typed/legacy/settings-workspace.ts');
  const guard=read('lib/production-guard.ts');
  const navigation=read('public/typed/workspace-navigation.ts');
  it('offers re-verification without treating a missing account session as admin authorization',()=>{
    expect(guard).toContain('googleAccountVerificationRequired:Boolean(google.configured&&google.members&&');
    expect(auth).toContain("adminMenuState==='verification-required'||(state.googleEnabled&&!state.authenticated)");
    expect(settings).toContain("reverifyAccount.href = '/api/auth/google/start'");
    expect(settings).toContain('reverifyAccount.hidden = true');
  });
  it('restores the prior navigation workspace when leaving settings',()=>{
    expect(navigation).toContain("const restoringFromSettings = main.getAttribute?.('data-workspace') === 'settings'");
    expect(settings).toContain("index !== 3 && button.classList.contains('active')");
  });
});

describe('strict admin menu policy',()=>{
  it('shows the link only for the verified Google administrator',()=>{
    expect(resolveAdminMenu({authenticated:true,admin:true,googleEnabled:true})).toBe('authorized');
    for(const payload of [null,{}, {authenticated:false,admin:true,googleEnabled:true},{authenticated:true,admin:false,googleEnabled:true},{authenticated:true,member:true,googleEnabled:true},{authenticated:true,admin:true,member:true,googleEnabled:true},{authenticated:true,admin:true,googleEnabled:false},{authenticated:true,googleEnabled:true},{authenticated:true,admin:'true',googleEnabled:true}])expect(resolveAdminMenu(payload)).not.toBe('authorized');
    expect(resolveAdminMenu({authenticated:true,admin:false,googleEnabled:true,googleAccountVerificationRequired:true})).toBe('verification-required');
  });
});


describe('Hafize home account entry',()=>{
 it('provides a generic login link but never reveals admin on an incomplete session',()=>{
  expect(read('public/index.html')).toMatch(/id="accountGoogleLink"[^>]*href="\/api\/auth\/google\/start"[^>]*hidden/);
  expect(read('lib/production-guard.ts')).toContain("redirect(res,user.owner?'/':'/member.html',cookies)");
  expect(resolveAdminMenu({authenticated:false,admin:false,googleEnabled:true,googleAccountVerificationRequired:true})).toBe('verification-required');
  expect(resolveAdminMenu({authenticated:true,admin:true,googleEnabled:true,googleAccountVerificationRequired:true})).toBe('verification-required');
 });
});
