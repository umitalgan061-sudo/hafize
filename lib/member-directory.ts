import {recordDevice,deviceSummary,changeDevice,type DeviceAction} from './account-device-summary.ts';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {analyticsWindow, summarizeSample, eventFilter, SAMPLE_LIMIT, DAY} from './admin-analytics.ts';
import type {AuditSample} from './admin-analytics.ts';

import {nextLocationRequest,locationRequestState,type LocationRequestAction} from './location-request.ts';

export type Identity = {sub:string; email:string; owner:boolean};
type Member = {sub:string; email:string; csrf:string; issuedAt:number};
const cookieName = '__Host-hafize_account';
const digest = (value:string) => createHash('sha256').update(value).digest('hex');
const cookie = (value:string, age:number) => cookieName+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const ttl = 7*86400;

export function memberDirectory(dir:string){
  mkdirSync(dir,{recursive:true,mode:0o700});
  const db = new DatabaseSync(join(dir,'accounts.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS accounts(sub TEXT PRIMARY KEY,email TEXT NOT NULL,city TEXT NOT NULL DEFAULT '',created INTEGER NOT NULL,seen INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY,sub TEXT NOT NULL,csrf TEXT NOT NULL,until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY,sub TEXT NOT NULL,time INTEGER NOT NULL,event TEXT NOT NULL,status INTEGER NOT NULL,ms INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS account_controls(sub TEXT PRIMARY KEY,suspended INTEGER NOT NULL DEFAULT 0,revoked_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS account_labels(sub TEXT PRIMARY KEY,labels TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE IF NOT EXISTS account_quota(sub TEXT PRIMARY KEY, daily_limit INTEGER NOT NULL DEFAULT 100, day INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS activity_subject ON activity(sub,id);
    CREATE INDEX IF NOT EXISTS activity_time ON activity(time);`);
  // Location/device columns are added in place so existing installations upgrade
  // without losing data. Coarse fields come from the request IP; lat/lng are only
  // ever written from the member's own device after an explicit permission grant.
  for(const col of ["ip TEXT NOT NULL DEFAULT ''","country TEXT NOT NULL DEFAULT ''","country_name TEXT NOT NULL DEFAULT ''","device TEXT NOT NULL DEFAULT ''","lat REAL","lng REAL","loc_acc REAL","loc_at INTEGER NOT NULL DEFAULT 0","loc_src TEXT NOT NULL DEFAULT ''"]){
    try{db.exec('ALTER TABLE accounts ADD COLUMN '+col);}catch{/* column already present */}
  }
  try{db.exec("ALTER TABLE activity ADD COLUMN device TEXT NOT NULL DEFAULT ''");}catch{/* column already present */}
  try{db.exec("ALTER TABLE accounts ADD COLUMN installations TEXT NOT NULL DEFAULT '{}'");}catch{/* column already present */}
  for(const col of ["location_request_enabled INTEGER NOT NULL DEFAULT 0","location_request_at INTEGER NOT NULL DEFAULT 0","location_request_state TEXT NOT NULL DEFAULT 'disabled'"]){try{db.exec('ALTER TABLE accounts ADD COLUMN '+col);}catch{/* already migrated */}}
  function deviceAction(sub:string,ref:string,action:DeviceAction,body:Record<string,unknown>){
    db.exec('BEGIN IMMEDIATE');
    try{const p=db.prepare('SELECT installations FROM accounts WHERE sub=?').get(sub);if(!p){db.exec('COMMIT');return {code:'NOT_FOUND',request:null};}
    const result=changeDevice(JSON.parse(String(p.installations||'{}')),ref,action,body,Date.now(),policy(sub).suspended);
    if(result.code==='OK'&&action!=='get')db.prepare('UPDATE accounts SET installations=? WHERE sub=?').run(JSON.stringify(result.records),sub);
    db.exec('COMMIT');return {code:result.code,request:result.request,persistent:result.persistent===true,consent:result.consent||''};
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function locationRequest(sub:string,action:LocationRequestAction,at=0){
    db.exec('BEGIN IMMEDIATE');
    try{
      const p=db.prepare('SELECT location_request_enabled,location_request_at,location_request_state,loc_at,loc_src FROM accounts WHERE sub=?').get(sub);
      if(!p){db.exec('COMMIT');return {code:'NOT_FOUND',request:null};}
      const result=nextLocationRequest({...p,suspended:policy(sub).suspended},action,at);
      if(result.code==='OK'&&action!=='get')db.prepare('UPDATE accounts SET location_request_enabled=?,location_request_at=?,location_request_state=? WHERE sub=?').run(Number(result.request.enabled),result.request.at,result.request.state,sub);
      db.exec('COMMIT');return result;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function touch(sub:string,geo:{ip?:string;country?:string;countryName?:string;device?:string}){
    if(!db.prepare('SELECT 1 FROM accounts WHERE sub=?').get(sub))return;
    db.prepare("UPDATE accounts SET ip=COALESCE(NULLIF(?,''),ip),country=COALESCE(NULLIF(?,''),country),country_name=COALESCE(NULLIF(?,''),country_name),device=COALESCE(NULLIF(?,''),device) WHERE sub=?")
      .run(geo.ip||'',geo.country||'',geo.countryName||'',geo.device||'',sub);
  }
  function locate(sub:string,lat:number,lng:number,accuracy:number){
    if(!db.prepare('SELECT 1 FROM accounts WHERE sub=?').get(sub))return 'NOT_FOUND';
    db.prepare('UPDATE accounts SET lat=?,lng=?,loc_acc=?,loc_at=?,loc_src=? WHERE sub=?').run(lat,lng,accuracy,Date.now(),'precise',sub);
    record(sub,'location.precise',200);
    return 'OK';
  }
  function clearLocation(sub:string){
    if(!db.prepare('SELECT 1 FROM accounts WHERE sub=?').get(sub))return 'NOT_FOUND';
    db.prepare('UPDATE accounts SET lat=NULL,lng=NULL,loc_acc=NULL,loc_at=0,loc_src=\'\' WHERE sub=?').run(sub);
    return 'OK';
  }
  function record(sub:string,event:string,status:number,ms=0,device=''){
    if(!db.prepare('SELECT 1 FROM accounts WHERE sub=?').get(sub))return;
    db.prepare('INSERT INTO activity(sub,time,event,status,ms,device) VALUES(?,?,?,?,?,?)').run(sub,Date.now(),event,status,ms,device.slice(0,80));
    db.prepare('UPDATE accounts SET seen=? WHERE sub=?').run(Date.now(),sub);
    db.prepare('DELETE FROM activity WHERE time<? OR id <= (SELECT MAX(id)-50000 FROM activity)').run(Date.now()-30*86400000);
  }
  function registerDevice(sub:string,id:string,device:string){
    const row=db.prepare('SELECT installations FROM accounts WHERE sub=?').get(sub);if(!row)return 'NOT_FOUND';
    let previous={};try{previous=JSON.parse(String(row.installations||'{}'));}catch{}
    db.prepare('UPDATE accounts SET installations=? WHERE sub=?').run(JSON.stringify(recordDevice(previous,id,device)),sub);
    return 'OK';
  }
  function login(user:Identity,issuedAt=Date.now(),device='',installationId=''){
    if(!user.owner&&policy(user.sub).suspended)throw Error('ACCOUNT_SUSPENDED');
    const token=randomBytes(32).toString('hex'), csrf=randomBytes(24).toString('base64url'), now=Date.now();
    db.prepare('INSERT INTO accounts(sub,email,created,seen) VALUES(?,?,?,?) ON CONFLICT(sub) DO UPDATE SET email=excluded.email,seen=excluded.seen').run(user.sub,user.email,now,now);
    db.prepare('DELETE FROM sessions WHERE until<=?').run(now);
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(digest(token),user.sub,csrf,issuedAt+ttl*1000);
    if(installationId){const row=db.prepare('SELECT installations FROM accounts WHERE sub=?').get(user.sub);let previous={};try{previous=JSON.parse(String(row?.installations||'{}'));}catch{}db.prepare('UPDATE accounts SET installations=? WHERE sub=?').run(JSON.stringify(recordDevice(previous,installationId,device,issuedAt)),user.sub);}
    record(user.sub,'login',200,0,device);
    return cookie(token,ttl);
  }
  function key(header:string|undefined){
    const token=header?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    return token && /^[a-f0-9]{64}$/.test(token)?digest(token):'';
  }
  // Restore only a previously verified owner session from the durable store.
  // The caller must verify both cookies and the configured Google owner identity.
  function restoreOwnerSession(header:string|undefined,member:Member){
    const hash=key(header),now=Date.now(),until=member.issuedAt+ttl*1000;
    if(!hash||!Number.isSafeInteger(member.issuedAt)||member.issuedAt>now||until<=now)return undefined;
    db.exec('BEGIN IMMEDIATE');
    try{
      db.prepare('INSERT INTO accounts(sub,email,created,seen) VALUES(?,?,?,?) ON CONFLICT(sub) DO UPDATE SET email=excluded.email').run(member.sub,member.email,member.issuedAt,now);
      db.prepare('INSERT OR IGNORE INTO sessions(key,sub,csrf,until) VALUES(?,?,?,?)').run(hash,member.sub,member.csrf,until);
      db.exec('COMMIT');
      return current(header);
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function current(header:string|undefined):Member|undefined{
    const hash=key(header);
    return hash?db.prepare('SELECT a.sub,a.email,s.csrf,s.until-604800000 AS issuedAt FROM sessions s JOIN accounts a ON a.sub=s.sub WHERE s.key=? AND s.until>?').get(hash,Date.now()) as Member|undefined:undefined;
  }
  function policy(sub:string){
    const row=db.prepare('SELECT suspended,revoked_at FROM account_controls WHERE sub=?').get(sub);
    return {suspended:row?.suspended===1,revokedAt:Number(row?.revoked_at||0)};
  }
  function control(sub:string,action:'suspend'|'restore'|'revoke',ownerEmail:string){
    const target=db.prepare('SELECT email FROM accounts WHERE sub=?').get(sub);
    if(!target)return 'NOT_FOUND';
    if(String(target.email).toLowerCase()===ownerEmail.toLowerCase())return 'OWNER_PROTECTED';
    const previous=policy(sub),now=Date.now();
    const suspended=action==='suspend'?true:action==='restore'?false:previous.suspended;
    const revokedAt=action==='restore'?previous.revokedAt:Math.max(previous.revokedAt,now);
    db.exec('BEGIN IMMEDIATE');
    try{
      db.prepare('INSERT INTO account_controls VALUES(?,?,?) ON CONFLICT(sub) DO UPDATE SET suspended=excluded.suspended,revoked_at=excluded.revoked_at').run(sub,Number(suspended),revokedAt);
      if(action!=='restore')db.prepare('DELETE FROM sessions WHERE sub=?').run(sub);
      db.prepare('INSERT INTO activity(sub,time,event,status,ms) VALUES(?,?,?,?,?)').run(sub,now,'admin.'+action,200,0);
      db.prepare('DELETE FROM activity WHERE time<? OR id <= (SELECT MAX(id)-50000 FROM activity)').run(now-30*DAY);
      db.exec('COMMIT');
      return 'OK';
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function labels(sub:string):string[]{
    const row=db.prepare('SELECT labels FROM account_labels WHERE sub=?').get(sub);
    return row?JSON.parse(String(row.labels)):[];
  }
  function setLabels(sub:string,values:string[]){
    if(!db.prepare('SELECT 1 FROM accounts WHERE sub=?').get(sub))return 'NOT_FOUND';
    db.exec('BEGIN IMMEDIATE');
    try{
      db.prepare('INSERT INTO account_labels VALUES(?,?) ON CONFLICT(sub) DO UPDATE SET labels=excluded.labels').run(sub,JSON.stringify(values));
      const now=Date.now();
      db.prepare('INSERT INTO activity(sub,time,event,status,ms) VALUES(?,?,?,?,?)').run(sub,now,'admin.labels',200,0);
      db.prepare('DELETE FROM activity WHERE time<? OR id <= (SELECT MAX(id)-50000 FROM activity)').run(now-30*DAY);
      db.exec('COMMIT');return 'OK';
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function quota(sub:string){
    const row=db.prepare('SELECT daily_limit,day,used FROM account_quota WHERE sub=?').get(sub);
    const day=Math.floor(Date.now()/DAY);
    return {dailyLimit:Number(row?.daily_limit??100),dailyUsed:Number(row?.day)===day?Number(row?.used??0):0};
  }
  function setQuota(sub:string,limit:number){
    if(!db.prepare('SELECT 1 FROM accounts WHERE sub=?').get(sub))return 'NOT_FOUND';
    db.prepare('INSERT INTO account_quota(sub,daily_limit) VALUES(?,?) ON CONFLICT(sub) DO UPDATE SET daily_limit=excluded.daily_limit').run(sub,limit);
    record(sub,'admin.quota',200);return 'OK';
  }
  function consumeQuota(sub:string){
    const day=Math.floor(Date.now()/DAY);
    db.exec('BEGIN IMMEDIATE');
    try{
      const q=quota(sub);
      if(q.dailyUsed>=q.dailyLimit){db.exec('COMMIT');return false;}
      db.prepare('INSERT INTO account_quota(sub,day,used) VALUES(?,?,?) ON CONFLICT(sub) DO UPDATE SET day=excluded.day,used=excluded.used').run(sub,day,q.dailyUsed+1);
      db.exec('COMMIT');return true;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function deleteAccount(sub:string,ownerEmail:string,expectedEmail:string){
    const account=db.prepare('SELECT email FROM accounts WHERE sub=?').get(sub);
    if(!account)return 'NOT_FOUND';
    if(String(account.email).toLowerCase()===ownerEmail.toLowerCase())return 'OWNER_PROTECTED';
    if(String(account.email)!==expectedEmail)return 'EMAIL_MISMATCH';
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const table of ['sessions','activity','account_controls','account_labels','account_quota','accounts'])db.prepare('DELETE FROM '+table+' WHERE sub=?').run(sub);
      db.exec('COMMIT');return 'OK';
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function list(query:URLSearchParams){
    // Retention must also apply to inactive installations when the owner reads logs.
    db.prepare('DELETE FROM activity WHERE time<?').run(Date.now()-30*86400000);
    if(query.get('view')==='analytics'){
      const now=Date.now();
      const trend=analyticsWindow(now).map(({start,end})=>({start,count:Number(db.prepare('SELECT count(*) n FROM activity WHERE time BETWEEN ? AND ?').get(start,end)?.n||0)}));
      const sample=db.prepare('SELECT status,ms,event FROM activity ORDER BY id DESC LIMIT ?').all(SAMPLE_LIMIT) as AuditSample[];
      return {view:'analytics',trend,...summarizeSample(sample),asOf:now};
    }
    if(query.get('view')==='summary'){
      const now=Date.now();
      const count=(sql:string,...args:number[])=>Number(db.prepare(sql).get(...args)?.n||0);
      return {view:'summary',storage:'sqlite',users:count('SELECT count(*) n FROM accounts'),
        active24h:count('SELECT count(*) n FROM accounts WHERE seen>=?',now-86400000),
        active7d:count('SELECT count(*) n FROM accounts WHERE seen>=?',now-7*86400000),
        events30d:count('SELECT count(*) n FROM activity'),
        events24h:count('SELECT count(*) n FROM activity WHERE time>=?',now-86400000)};
    }
    const search='%'+(query.get('q')||'').slice(0,160).replace(/[!_%]/g,'!$&')+'%';
    const sub=(query.get('user')||'').slice(0,64);
    const offset=Math.max(0,Math.min(1000000,Number.parseInt(query.get('offset')||'0',10)||0));
    if(query.get('view')==='map'){
      // Everyone active in the last 7 days; members who shared precise coordinates
      // (loc_at>0) are ordered first so the live map fills from real device fixes.
      const rows=db.prepare("SELECT sub,email,city,country,country_name,device,lat,lng,loc_acc,loc_at,loc_src,seen,installations FROM accounts WHERE (?<>'' AND sub=?) OR (?='' AND seen>=?) ORDER BY (loc_at>0) DESC,seen DESC LIMIT 200")
        .all(sub,sub,sub,Date.now()-7*86400000).map(({installations,...row})=>{let records={};try{records=JSON.parse(String(installations||'{}'));}catch{}return {...row,deviceSummary:deviceSummary(records),labels:labels(String(row.sub))};});
      return {view:'map',rows,asOf:Date.now()};
    }
    const view=query.get('view')==='events'?'events':'users';
    if(view==='users'){
      const where=" WHERE email LIKE ? ESCAPE '!' OR city LIKE ? ESCAPE '!' OR country_name LIKE ? ESCAPE '!' OR sub IN (SELECT sub FROM account_labels WHERE labels LIKE ? ESCAPE '!')";
      return {view,total:db.prepare('SELECT count(*) n FROM accounts'+where).get(search,search,search,search)?.n,rows:db.prepare('SELECT sub,email,city,created,seen,ip,country,country_name,device,installations,lat,lng,loc_acc,loc_at,loc_src,location_request_enabled,location_request_at,location_request_state FROM accounts'+where+' ORDER BY seen DESC,sub LIMIT 50 OFFSET ?').all(search,search,search,search,offset).map(({installations,...row})=>{let records={};try{records=JSON.parse(String(installations||'{}'));}catch{}return {...row,deviceSummary:deviceSummary(records),locationRequest:locationRequestState({location_request_enabled:row.location_request_enabled,location_request_at:row.location_request_at,location_request_state:row.location_request_state}),...policy(String(row.sub)),labels:labels(String(row.sub)),...quota(String(row.sub))};})};
    }
    const filter=eventFilter(query);
    const join=" FROM activity e JOIN accounts a ON a.sub=e.sub WHERE (?='' OR a.sub=?) AND (a.email LIKE ? ESCAPE '!' OR e.event LIKE ? ESCAPE '!') AND e.time>=? AND (?=0 OR (e.status>=? AND e.status<?)) AND (?='' OR e.event=?)";
    const args=[sub,sub,search,search,Date.now()-filter.days*DAY,filter.category,filter.category*100,(filter.category+1)*100,filter.type,filter.type];
    return {view,total:db.prepare('SELECT count(*) n'+join).get(...args)?.n,rows:db.prepare('SELECT a.email,e.time,e.event,e.status,e.ms,e.device'+join+' ORDER BY e.id DESC LIMIT 50 OFFSET ?').all(...args,offset)};
  }
  return {login,current,restoreOwnerSession,list,registerDevice,deviceAction,record,touch,locate,clearLocation,locationRequest,policy,control,setLabels,setQuota,consumeQuota,deleteAccount,close(){db.close();},city(sub:string,value:string){db.prepare('UPDATE accounts SET city=? WHERE sub=?').run(value,sub);record(sub,'location.update',200);},logout(header:string|undefined){db.prepare('DELETE FROM sessions WHERE key=?').run(key(header));return cookie('',0);}};
}
