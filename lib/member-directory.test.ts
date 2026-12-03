import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {expect,it} from 'vitest';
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
