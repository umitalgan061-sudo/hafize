import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';

// The platform layer (lib/hafize-platform.ts) answers 401 unless the
// production guard attached a principal, and the guard attaches one only for
// paths in its platformPath list. A platform route missing from that list is
// unreachable in production: the emergency stop was, until this check.
const read=(f:string)=>readFileSync(new URL('./'+f,import.meta.url),'utf8');
function guardPrefixes(){
 const src=read('production-guard.ts');
 const at=src.indexOf('function platformPath(');
 return [...src.slice(at,src.indexOf('\n  }',at)).matchAll(/'(\/api\/[^']+)'/g)].map(m=>m[1]!);
}
function platformRoutes(){
 const src=read('hafize-platform.ts');
 const m=/if \(!\/\^\\\/api\\\/\(([^)]*(?:\([^)]*\))?[^)]*)\)\(\\\/\|\$\)\//.exec(src);
 if(!m)throw Error('platform route pattern not found');
 // Expand "skills\/(catalog|bundles|updates)" into its routes.
 return m[1]!.split(/\|(?![^(]*\))/).flatMap(part=>{
  const nested=/^([a-z-]+)\\\/\(([^)]+)\)$/.exec(part);
  return nested?nested[2]!.split('|').map(x=>'/api/'+nested[1]+'/'+x):['/api/'+part];
 });
}
describe('platform routes behind the production guard',()=>{
 it('reads both lists',()=>{
  expect(platformRoutes()).toContain('/api/emergency-stop');
  expect(platformRoutes()).toContain('/api/skills/catalog');
  expect(guardPrefixes().length).toBeGreaterThan(20);
 });
 it('covers every platform route, so each gets a principal and CSRF check instead of a blanket 401',()=>{
  const prefixes=guardPrefixes();
  const missing=platformRoutes().filter(r=>!prefixes.some(p=>r===p||r.startsWith(p+'/')));
  expect(missing).toEqual([]);
 });
});

describe('platform calls from the app',()=>{
 // hafizeApi.platform() refuses any path outside its own list before sending,
 // which kept the emergency stop, learning and benchmark panels from working.
 const api=readFileSync(new URL('../public/typed/hafize-api.ts',import.meta.url),'utf8');
 const line=api.split('\n').find(l=>l.includes('INVALID_PLATFORM_PATH'))!;
 const allowed=new RegExp(/if \(!\/(.+?)\/\.test\(path\)\)/.exec(line)![1]!);
 const calls=()=>{
  const files=[readFileSync(new URL('../public/typed/platform-panel.ts',import.meta.url),'utf8')];
  return [...new Set(files.flatMap(src=>[...src.matchAll(/\.platform(?:<[^>]*>)?\(\s*[`']([^`'$?]+)/g)].map(m=>m[1]!)))];
 };
 it('lets every path the app calls through',()=>{
  const used=calls();
  expect(used).toEqual(expect.arrayContaining(['/api/emergency-stop','/api/learning/report','/api/benchmark']));
  expect(used.filter(p=>!allowed.test(p))).toEqual([]);
 });
 it('still refuses anything else',()=>{
  for(const p of ['/api/chat','/api/admin/system','/api/emergency-stopx','/api/learningx'])expect(allowed.test(p)).toBe(false);
 });
});
