import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {expect,it,vi} from 'vitest';
import {memberDirectory} from './member-directory.ts';

it('isolates two Google sessions, lists only requested events, and revokes on logout',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-accounts-'));
  try{
    const db=memberDirectory(dir);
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
  }finally{rmSync(dir,{recursive:true,force:true});}
});

 it('removes expired audit events on a read even without new activity',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-audit-retention-'));
  const now=Date.now();const clock=vi.spyOn(Date,'now').mockReturnValue(now-31*86400000);
  try{
    const db=memberDirectory(dir);
    db.login({email:'test@gmail.com',sub:'103',owner:false});
    expect(db.list(new URLSearchParams({view:'events'})).total).toBe(1);
    clock.mockReturnValue(now);
    expect(db.list(new URLSearchParams({view:'events'})).total).toBe(0);
    expect(db.list(new URLSearchParams({view:'users'})).total).toBe(1);
  }finally{clock.mockRestore();rmSync(dir,{recursive:true,force:true});}
});

it('reports total and recent active accounts without exposing personal data in summary',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hafize-admin-overview-'));
  const now=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(now-8*86400000);
  try{
    const db=memberDirectory(dir);
    db.login({email:'old@gmail.com',sub:'201',owner:false});
    clock.mockReturnValue(now-2*86400000);
    db.login({email:'week@gmail.com',sub:'202',owner:false});
    clock.mockReturnValue(now);
    db.login({email:'today@gmail.com',sub:'203',owner:true});
    expect(db.list(new URLSearchParams({view:'summary'}))).toMatchObject({view:'summary',storage:'sqlite',users:3,active24h:1,active7d:2,events24h:1,events30d:3});
  }finally{clock.mockRestore();rmSync(dir,{recursive:true,force:true});}
});
