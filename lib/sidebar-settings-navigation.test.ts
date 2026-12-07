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
