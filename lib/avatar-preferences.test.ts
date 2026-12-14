import {describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import * as animalArt from '../public/typed/animal-avatar-art.ts';
import {AVATAR_IDS,createAvatarPreferencesStore,validateAvatarPreferences} from './avatar-preferences.ts';
const prefs={avatar:'tiger',rotation:'fixed',intensity:'high',hero:true};
const env={UPSTASH_REDIS_REST_URL:'https://test.upstash.io',UPSTASH_REDIS_REST_TOKEN:'test'};
const recoveryKey=Buffer.alloc(32,5);
function fixture(){
 const data=new Map<string,string>();
 const fetchImpl=vi.fn(async(_url:unknown,init?:RequestInit)=>{
  const a=JSON.parse(String(init?.body));let result:unknown;
  if(a[0]==='GET')result=data.get(a[1])??null;
  else if(a[0]==='EVAL'){const previous=data.get(a[3])||'';if(previous===a[4]){data.set(a[3],a[5]);result=1;}else result=0;}
  else throw Error('unexpected command');
  return Response.json({result});
 });
 return {make:(now?:()=>number)=>createAvatarPreferencesStore({env,recoveryKey,fetchImpl:fetchImpl as typeof fetch,now}),data,fetchImpl};
}
describe('voice avatar account settings',()=>{
 it('persists isolated settings and rejects stale writes',async()=>{
  const f=fixture(),s=f.make(),initial=await s.read('a');
  const saved=await s.write('a',{scope:initial.scope,base:null,preferences:prefs});
  expect(saved.ok).toBe(true);
  expect((await f.make().read('a')).preferences).toEqual(prefs);
  expect((await s.read('b')).preferences).toBeNull();
  await expect(s.write('b',{scope:initial.scope,base:null,preferences:prefs})).rejects.toMatchObject({status:409});
  expect(await s.write('a',{scope:initial.scope,base:null,preferences:{...prefs,avatar:'owl'}})).toEqual({ok:false});
  expect((await s.read('a')).preferences).toEqual(prefs);
 });
 it('serves repeated polls from a short cache that every successful write updates',async()=>{
  let t=1_000;const f=fixture(),s=f.make(()=>t),first=await s.read('a');
  const gets=()=>f.fetchImpl.mock.calls.filter(c=>JSON.parse(String(c[1]?.body))[0]==='GET').length;
  for(let i=0;i<7;i++){t+=45_000;await s.read('a');}
  expect(gets()).toBe(2);
  await s.write('a',{scope:first.scope,base:null,preferences:prefs});
  const afterWrite=gets();
  expect((await s.read('a')).preferences).toEqual(prefs);
  expect(gets()).toBe(afterWrite);
  const other=f.make(()=>t),seen=await other.read('a');
  await other.write('a',{scope:seen.scope,base:seen.revision,preferences:{...prefs,avatar:'owl'}});
  t+=5*60_000;expect((await s.read('a')).preferences?.avatar).toBe('owl');
 });
 it('validates the complete preference shape and fails closed without storage',async()=>{
  expect(validateAvatarPreferences(prefs)).toEqual(prefs);
  for(const invalid of [{...prefs,avatar:'unknown'},{...prefs,rotation:['fixed']},{...prefs,hero:'true'},{...prefs,secret:'extra'}])expect(()=>validateAvatarPreferences(invalid)).toThrow('AVATAR_PREFERENCES_INVALID');
  await expect(createAvatarPreferencesStore({env:{},recoveryKey}).read('a')).rejects.toMatchObject({code:'AVATAR_SYNC_NOT_CONFIGURED'});
 });
});
describe('native avatar artwork',()=>{
 const load=()=>animalArt;
 it('contains every requested animal plus two extras, distinct art and collision-free defs',()=>{
  const a=load();expect(a.ids).toEqual([...AVATAR_IDS]);
  const svgs=a.ids.map((id:string)=>a.art(id));
  expect(new Set(svgs.map((s:string)=>s.replace(/hz-av-\d+/g,'id'))).size).toBe(9);
  for(const svg of svgs){expect(svg).toContain('viewBox="0 0 240 188"');expect(svg).toContain('av-body');expect(svg).toContain('av-texture');expect(svg).not.toMatch(/<script|<image|https?:|onload=/i);}
  expect(a.art('tiger')).not.toEqual(a.art('tiger'));
 });
 it('handles invalid preferences and deterministic daily/session rotation',()=>{
  const a=load();expect(a.normalize({avatar:'bad',rotation:'bad',hero:'yes'})).toEqual(a.defaults);
  expect(a.active(prefs)).toBe('tiger');
  expect(a.active({...prefs,rotation:'daily'},new Date(2026,10,30))).toBe(a.active({...prefs,rotation:'daily'},new Date(2026,10,30,21)));
  expect(a.active({...prefs,rotation:'daily'},new Date(2026,10,30))).not.toBe(a.active({...prefs,rotation:'daily'},new Date(2026,11,1)));
  expect(a.active({...prefs,rotation:'session'},new Date(),2)).toBe('tiger');
 });
 it('connects real dialogue states to the single live animal engine and keeps the PWA shell current',()=>{
  const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../public/animal-avatar.css',import.meta.url),'utf8'),host=readFileSync(new URL('../public/home-voice-luminous-core.js',import.meta.url),'utf8'),sw=readFileSync(new URL('../public/sw-policy.ts',import.meta.url),'utf8');
  expect(html).toContain('/typed-build/animal-avatar-settings.js');
  const settings=readFileSync(new URL('../public/typed/animal-avatar-settings.ts',import.meta.url),'utf8');
  expect(settings).toContain("import * as A from './animal-avatar-art.ts'");
  expect(settings).not.toMatch(/A\.art\(|innerHTML\s*=/);
  expect(settings).toContain("host.dataset.avatarLoad='loading'");
  for(const state of ['listening','thinking','speaking'])expect(css).toContain('data-dialogue-state='+state);
  expect(css).toContain('prefers-reduced-motion');expect(css).toContain('display:none!important');
  expect(host).not.toContain('HafizeButterfly');expect(host).toContain("hafize:voice-output-state");
  expect(animalArt.normalize({...prefs,appearance:'classic'})).toMatchObject({avatar:'tiger',appearance:'realistic'});
  for(const file of ['typed-build/animal-avatar-settings.js','animal-avatar.css','avatars/realistic-v1/pack-0.webp','avatars/realistic-v1/pack-1.webp','avatars/realistic-v1/pack-2.webp'])expect(sw).toContain('"/'+file+'"');
 });
});

it('round-trips studio preferences while retaining old records',async()=>{const f=fixture(),store=f.make(),scope=(await store.read('a')).scope;const studio={...prefs,framing:'full',quality:'ultra',scene:'cinematic'};expect(validateAvatarPreferences(studio)).toEqual(studio);expect(validateAvatarPreferences(prefs)).toEqual(prefs);for(const invalid of [{...studio,framing:'invalid'},{...studio,quality:'max'},{...studio,scene:['clean']}])expect(()=>validateAvatarPreferences(invalid)).toThrow('AVATAR_PREFERENCES_INVALID');expect((await store.write('a',{scope,base:null,preferences:studio})).ok).toBe(true);expect((await f.make().read('a')).preferences).toEqual(studio);expect(animalArt.normalize(prefs)).toMatchObject({framing:'full',quality:'high',scene:'premium'});});
