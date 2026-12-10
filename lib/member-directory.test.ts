import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {expect,it,vi} from 'vitest';
import {memberDirectory} from './member-directory.ts';
type Directory=ReturnType<typeof memberDirectory>;
const closeAndRemove=(db:Directory|undefined,dir:string)=>{db?.close();rmSync(dir,{recursive:true,force:true});};

it('isolates two Google sessions, lists only requested events, and revokes on logout',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-accounts-'));
  let db:Directory|undefined;
  try{
    db=memberDirectory(dir);
    const first=db.login({email:'a@gmail.com',sub:'101',owner:true});
    const second=db.login({email:'b@gmail.com',sub:'102',owner:false});
    expect(db.current(first)?.sub).toBe('101');
    expect(db.current(second)?.sub).toBe('102');
    expect(db.current(second.replace(/=./,'=Z'))).toBeUndefined();
    db.city('102','Ankara');
    expect(db.list(new URLSearchParams({q:'Ankara'})).rows).toMatchObject([{email:'b@gmail.com'}]);
    expect(db.list(new URLSearchParams({view:'events',user:'101'})).rows).toMatchObject([{event:'login',email:'a@gmail.com'}]);
    db.logout(second);expect(db.current(second)).toBeUndefined();
    expect(db.current(first)?.sub).toBe('101');
  }finally{closeAndRemove(db,dir);}
});

 it('removes expired audit events on a read even without new activity',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-audit-retention-'));
  const now=Date.now();const clock=vi.spyOn(Date,'now').mockReturnValue(now-31*86400000);
  let db:Directory|undefined;
  try{
    db=memberDirectory(dir);
    db.login({email:'test@gmail.com',sub:'103',owner:false});
    expect(db.list(new URLSearchParams({view:'events'})).total).toBe(1);
    clock.mockReturnValue(now);
    expect(db.list(new URLSearchParams({view:'events'})).total).toBe(0);
    expect(db.list(new URLSearchParams({view:'users'})).total).toBe(1);
  }finally{clock.mockRestore();closeAndRemove(db,dir);}
});

it('reports total and recent active accounts without exposing personal data in summary',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-admin-overview-'));
  const now=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(now-8*86400000);
  let db:Directory|undefined;
  try{
    db=memberDirectory(dir);
    db.login({email:'old@gmail.com',sub:'201',owner:false});
    clock.mockReturnValue(now-2*86400000);
    db.login({email:'week@gmail.com',sub:'202',owner:false});
    clock.mockReturnValue(now);
    db.login({email:'today@gmail.com',sub:'203',owner:true});
    expect(db.list(new URLSearchParams({view:'summary'}))).toMatchObject({view:'summary',storage:'sqlite',users:3,active24h:1,active7d:2,events24h:1,events30d:3});
  }finally{clock.mockRestore();closeAndRemove(db,dir);}
});

it('suspends, restores and revokes members without allowing owner changes',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-account-control-'));
  const now=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(now);
  let db:Directory|undefined;
  try{
    db=memberDirectory(dir);
    const owner={sub:'100',email:'owner@gmail.com',owner:true},member={sub:'101',email:'member@gmail.com',owner:false};
    const o=db.login(owner),a=db.login(member),b=db.login(member);
    expect(db.control('100','suspend',owner.email)).toBe('OWNER_PROTECTED');
    expect(db.control('999','revoke',owner.email)).toBe('NOT_FOUND');
    clock.mockReturnValue(now+1000);
    expect(db.control('101','suspend',owner.email)).toBe('OK');
    expect(db.policy('101')).toEqual({suspended:true,revokedAt:now+1000});
    expect(db.current(a)).toBeUndefined();expect(db.current(b)).toBeUndefined();
    expect(()=>db.login(member)).toThrow('ACCOUNT_SUSPENDED');
    expect(db.current(o)?.sub).toBe('100');
    clock.mockReturnValue(now+2000);
    expect(db.control('101','restore',owner.email)).toBe('OK');
    const fresh=db.login(member);
    expect(db.current(fresh)?.issuedAt).toBe(now+2000);
    expect(db.control('101','revoke',owner.email)).toBe('OK');
    expect(db.current(fresh)).toBeUndefined();
    expect(db.policy('101').suspended).toBe(false);
    expect(db.list(new URLSearchParams('view=events&event=admin.suspend')).total).toBe(1);
  }finally{clock.mockRestore();closeAndRemove(db,dir);}
});

it('captures coarse geo/device, stores precise coordinates and exposes a map view',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-location-'));
  let db:Directory|undefined;
  try{
    db=memberDirectory(dir);
    db.login({email:'member@gmail.com',sub:'301',owner:false});
    db.touch('301',{ip:'88.255.0.1',country:'TR',countryName:'Türkiye',device:'iOS · Safari'});
    // A later touch without an IP must not wipe the previously captured coarse data.
    db.touch('301',{});
    expect(db.locate('301',41.0082,28.9784,25)).toBe('OK');
    expect(db.locate('999',0,0,0)).toBe('NOT_FOUND');
    const users=db.list(new URLSearchParams('view=users')).rows as Record<string,unknown>[];
    expect(users[0]).toMatchObject({country:'TR',country_name:'Türkiye',device:'iOS · Safari',ip:'88.255.0.1',lat:41.0082,lng:28.9784,loc_src:'precise'});
    // Searchable by country name.
    expect(db.list(new URLSearchParams('q=Türkiye')).total).toBe(1);
    const map=db.list(new URLSearchParams('view=map')) as {view:string;rows:Record<string,unknown>[]};
    expect(map.view).toBe('map');
    expect(map.rows[0]).toMatchObject({sub:'301',country:'TR',lat:41.0082,lng:28.9784,loc_src:'precise'});
  }finally{closeAndRemove(db,dir);}
});

it('enforces daily chat quota, resets at UTC midnight and protects deletion',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hafize-quota-delete-'));
 const now=Date.UTC(2026,11,3,12),clock=vi.spyOn(Date,'now').mockReturnValue(now);
 let db:Directory|undefined;
 try{
  db=memberDirectory(dir);const owner={sub:'100',email:'owner@gmail.com',owner:true},member={sub:'101',email:'member@gmail.com',owner:false};
  db.login(owner);const session=db.login(member);
  expect(db.setQuota('101',2)).toBe('OK');
  expect(db.consumeQuota('101')).toBe(true);expect(db.consumeQuota('101')).toBe(true);expect(db.consumeQuota('101')).toBe(false);
  clock.mockReturnValue(now+86400000);
  expect(db.consumeQuota('101')).toBe(true);
  db.setLabels('101',['Beta']);db.city('101','Ankara');
  expect(db.deleteAccount('100',owner.email,owner.email)).toBe('OWNER_PROTECTED');
  expect(db.deleteAccount('101',owner.email,'wrong@gmail.com')).toBe('EMAIL_MISMATCH');
  expect(db.deleteAccount('101',owner.email,member.email)).toBe('OK');
  expect(db.current(session)).toBeUndefined();
  expect(db.list(new URLSearchParams('q=member@gmail.com')).total).toBe(0);
  expect(db.list(new URLSearchParams('view=events&user=101')).total).toBe(0);
  const fresh=db.login(member);
  expect(db.current(fresh)?.sub).toBe('101');
  expect(db.list(new URLSearchParams('q=member@gmail.com')).rows).toMatchObject([{dailyLimit:100,dailyUsed:0,labels:[],city:''}]);
 }finally{clock.mockRestore();closeAndRemove(db,dir);}
});


it('keeps the device of each login separate from the latest profile',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-login-device-'));
  let db:Directory|undefined;
  const now=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(now);
  try{
    db=memberDirectory(dir);
    const member={email:'member@example.com',sub:'401',owner:false};
    db.login(member,now,'Telefon · Android · Chrome');
    clock.mockReturnValue(now+1000);
    db.login(member,now+1000,'Bilgisayar · Windows · Edge');
    db.touch(member.sub,{device:'Tablet · iOS · Safari'});
    expect(db.list(new URLSearchParams({view:'events',event:'login',user:member.sub})).rows).toMatchObject([{event:'login',time:now+1000,device:'Bilgisayar · Windows · Edge'},{event:'login',time:now,device:'Telefon · Android · Chrome'}]);
  }finally{clock.mockRestore();closeAndRemove(db,dir);}
});

it('persists optional location request decisions and removes them with the account',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-location-request-'));
  let db:Directory|undefined;
  const now=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(now);
  try{
    db=memberDirectory(dir);
    const member={email:'member@example.com',sub:'501',owner:false};
    db.login(member);
    expect(db.locationRequest(member.sub,'request').code).toBe('REQUESTS_DISABLED');
    expect(db.locationRequest(member.sub,'enable').request?.enabled).toBe(true);
    expect(db.locationRequest(member.sub,'request').request?.state).toBe('pending');
    expect(db.locationRequest(member.sub,'request').code).toBe('ALREADY_PENDING');
    expect(db.locationRequest(member.sub,'decline',now).request?.state).toBe('declined');
    db.close();db=memberDirectory(dir);
    expect(db.locationRequest(member.sub,'get').request?.state).toBe('declined');
    expect(db.locationRequest(member.sub,'request').code).toBe('REQUEST_COOLDOWN');
    expect(db.deleteAccount(member.sub,'owner@example.com',member.email)).toBe('OK');
    expect(db.locationRequest(member.sub,'get').code).toBe('NOT_FOUND');
  }finally{clock.mockRestore();closeAndRemove(db,dir);}
});

it('groups registered browser logins per account without exposing installation keys',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hafize-device-summary-'));let db:Directory|undefined;
 try{
  db=memberDirectory(dir);
  const member={sub:'301',email:'member@gmail.com',owner:false},now=Date.now();
  db.login(member,now,'Telefon · Android · Chrome','a'.repeat(64));
  db.login(member,now,'Telefon · Android · Chrome','a'.repeat(64));
  db.login(member,now,'Bilgisayar · Windows · Edge','b'.repeat(64));
  const row=db.list(new URLSearchParams('view=users')).rows?.[0];
  expect(row).toMatchObject({deviceSummary:{total:2,phone:1,computer:1,tablet:0}});
  expect(JSON.stringify(row)).not.toContain('a'.repeat(64));
  expect(JSON.stringify(row)).not.toContain('installations');
 }finally{closeAndRemove(db,dir);}
});


it('loads an explicitly selected account even outside the initial map page',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hafize-target-map-'));let db:Directory|undefined;
 const now=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(now);
 try{
  db=memberDirectory(dir);
  db.login({sub:'111',email:'first@example.com',owner:false},now,'Telefon · iOS','a'.repeat(64));
  clock.mockReturnValue(now+8*86400000);
  db.login({sub:'222',email:'second@example.com',owner:false});
  expect(db.list(new URLSearchParams('view=map')).rows?.map(r=>r.sub)).toEqual(['222']);
  expect(db.list(new URLSearchParams('view=map&user=111')).rows?.map(r=>r.sub)).toEqual(['111']);
  expect(db.list(new URLSearchParams('view=map&user=999')).rows).toEqual([]);
 }finally{clock.mockRestore();closeAndRemove(db,dir);}
});
