import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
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
    expect(settings).toContain('admin.row.hidden = true');
    expect(auth).toContain("adminMenuState==='authorized'");
    expect(auth).toContain("session.admin===true");
    expect(auth).toContain("session.admin===false");
  });
});

describe('settings account recovery',()=>{
  const auth=read('public/typed/auth.ts');
  const settings=read('public/typed/legacy/settings-workspace.ts');
  const guard=read('lib/production-guard.ts');
  const navigation=read('public/typed/workspace-navigation.ts');
  it('offers re-verification without treating a missing account session as admin authorization',()=>{
    expect(guard).toContain('googleAccountVerificationRequired:Boolean(current?.ok&&google.configured&&google.members&&!member)');
    expect(auth).toContain("recovery.hidden=adminMenuState!=='verification-required'");
    expect(settings).toContain("reverifyAccount.href = '/api/auth/google/start'");
    expect(settings).toContain('reverifyAccount.hidden = true');
  });
  it('restores the prior navigation workspace when leaving settings',()=>{
    expect(navigation).toContain("const restoringFromSettings = main.getAttribute?.('data-workspace') === 'settings'");
    expect(settings).toContain("index !== 3 && button.classList.contains('active')");
  });
});
