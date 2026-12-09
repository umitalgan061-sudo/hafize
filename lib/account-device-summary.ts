import {nextLocationRequest,locationRequestState,type LocationRequestAction} from './location-request.ts';
import {projectSharedLocation} from './shared-location-view.ts';
import {createHmac,randomBytes,createHash} from 'node:crypto';
export const DEVICE_RETENTION_MS=30*86400000;
export const DEVICE_LIMIT=32;
const COOKIE='__Host-hafize_installation';
export type DeviceKind='phone'|'computer'|'tablet'|'unknown';
export type DeviceRecord={kind:DeviceKind;label:string;seen:number;tag?:string;location_request_enabled?:boolean;location_request_at?:number;location_request_state?:string;loc_src?:string;loc_at?:number;lat?:number;lng?:number;loc_acc?:number;loc_persistent?:boolean;loc_consent?:string};
export type DeviceSummary={phone:number;computer:number;tablet:number;unknown:number;total:number;recent:Array<{kind:DeviceKind;label:string;seen:number;ref:string;tag:string;locationRequest:ReturnType<typeof locationRequestState>;lat?:number|null;lng?:number|null;loc_acc?:number|null;loc_at?:number;loc_src?:string;loc_persistent?:boolean}>};
export function deviceKind(label:string):DeviceKind{
 const kind=label.split(' · ')[0];
 return kind==='Telefon'?'phone':kind==='Bilgisayar'?'computer':kind==='Tablet'?'tablet':'unknown';
}
// Random first-party installation token; never fingerprint hardware or cross sites.
export function installationIdFromCookie(cookie:string|undefined,sub:string,secret:string){
 const token=cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
 return token&&/^[a-f0-9]{64}$/.test(token)?createHmac('sha256',secret).update('hafize-installation-v1:'+sub+':'+token).digest('hex'):'';
}
export const deviceRef=(id:string)=>createHash('sha256').update('hafize-device-ref:'+id).digest('hex');
export function installationAtLogin(cookie:string|undefined,sub:string,secret:string){
 const raw=cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
 const token=raw&&/^[a-f0-9]{64}$/.test(raw)?raw:randomBytes(32).toString('hex');
 return {id:createHmac('sha256',secret).update('hafize-installation-v1:'+sub+':'+token).digest('hex'),cookie:COOKIE+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000'};
}
export function normalizedDeviceRecords(value:unknown,now=Date.now()):Record<string,DeviceRecord>{
 const entries: [string,DeviceRecord][]=[];
 if(value&&typeof value==='object'&&!Array.isArray(value)){
  for(const [key,row] of Object.entries(value)){
   if(!/^[a-f0-9]{64}$/.test(key)||!row||typeof row!=='object'||typeof row.label!=='string'||!Number.isSafeInteger(row.seen)||row.seen>now||row.seen<=now-DEVICE_RETENTION_MS)continue;
   const label=row.label.slice(0,80);
   const safe:DeviceRecord={kind:deviceKind(label),label,seen:row.seen,tag:typeof row.tag==='string'?row.tag.slice(0,60):'',location_request_enabled:row.location_request_enabled===true,location_request_at:Number(row.location_request_at)||0,location_request_state:typeof row.location_request_state==='string'?row.location_request_state:'disabled'};
   const persistent=row.loc_persistent===true&&typeof row.loc_consent==='string'&&/^[a-f0-9]{32}$/.test(row.loc_consent);
   const point=projectSharedLocation(row,now,persistent?DEVICE_RETENTION_MS:undefined);
   if(point.loc_src==='precise')Object.assign(safe,{lat:point.lat,lng:point.lng,loc_acc:point.loc_acc,loc_at:point.loc_at,loc_src:'precise'});
   if(persistent&&point.loc_src==='precise'){safe.loc_persistent=true;safe.loc_consent=row.loc_consent;}
   entries.push([key,safe]);
  }
 }
 return Object.fromEntries(entries.sort((a,b)=>b[1].seen-a[1].seen).slice(0,DEVICE_LIMIT));
}
export function deviceSummary(value:unknown,now=Date.now()):DeviceSummary{
 const recent=Object.entries(normalizedDeviceRecords(value,now)).map(([key,row])=>({kind:row.kind,label:row.label,seen:row.seen,ref:deviceRef(key),tag:row.tag||'',locationRequest:locationRequestState(row,now),...projectSharedLocation({lat:row.lat,lng:row.lng,loc_acc:row.loc_acc,loc_at:row.loc_at,loc_src:row.loc_src,loc_persistent:row.loc_persistent===true},now,row.loc_persistent?DEVICE_RETENTION_MS:undefined)})).sort((a,b)=>b.seen-a.seen);
 const result:DeviceSummary={phone:0,computer:0,tablet:0,unknown:0,total:recent.length,recent};
 for(const row of recent)result[row.kind]++;
 return result;
}
export function recordDevice(value:unknown,id:string,label:string,now=Date.now()){
 const records=normalizedDeviceRecords(value,now);
 if(/^[a-f0-9]{64}$/.test(id)){records[id]={...records[id],kind:deviceKind(label),label:label.slice(0,80),seen:now};}
 return normalizedDeviceRecords(records,now);
}

export type DeviceAction=LocationRequestAction|'tag'|'clear'|'share'|'share_persistent'|'refresh_persistent';
export function changeDevice(value:unknown,ref:string,action:DeviceAction,body:Record<string,unknown>,now=Date.now(),suspended=false){
 const records=normalizedDeviceRecords(value,now),key=Object.keys(records).find(id=>deviceRef(id)===ref);
 if(!key)return {code:'NOT_FOUND',records,request:null};
 const row=records[key];
 if(action==='tag'){if(typeof body.tag!=='string'||body.tag.length>60)return {code:'INVALID_TAG',records,request:null};row.tag=body.tag.trim();}
 else if(action==='clear'){delete row.lat;delete row.lng;delete row.loc_acc;delete row.loc_at;delete row.loc_src;delete row.loc_persistent;delete row.loc_consent;}
 else if(action==='share'||action==='share_persistent'||action==='refresh_persistent'){
  if(suspended)return {code:'LOCATION_DENIED',records,request:locationRequestState(row,now)};
  if(action==='refresh_persistent'&&(!row.loc_persistent||!row.loc_consent||body.consent!==row.loc_consent))return {code:'PERSISTENT_SHARE_DISABLED',records,request:locationRequestState(row,now)};
  const {lat,lng,accuracy}=body;
  if(typeof lat!=='number'||typeof lng!=='number'||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180||typeof accuracy!=='number'||!Number.isFinite(accuracy)||accuracy<0)return {code:'INVALID_LOCATION',records,request:null};
  const requested=Object.hasOwn(body,'at');
  if(requested){
   const current=locationRequestState(row,now);
   if(suspended||!current.enabled||current.state!=='pending'||!Number.isSafeInteger(body.at)||body.at!==current.at)return {code:'REQUEST_NOT_PENDING',records,request:current};
  }
  Object.assign(row,{lat,lng,loc_acc:Math.min(accuracy,1000000),loc_at:now,loc_src:'precise'});
  if(action==='share_persistent'){row.loc_persistent=true;row.loc_consent=randomBytes(16).toString('hex');}
  if(row.loc_persistent)row.seen=now;
  if(requested)row.location_request_state='shared';
 }else{
  const result=nextLocationRequest({...row,suspended},action,Number(body.at)||0,now);
  if(result.code!=='OK')return {code:result.code,records,request:result.request};
  Object.assign(row,{location_request_enabled:result.request.enabled,location_request_at:result.request.at,location_request_state:result.request.state});
 }
 return {code:'OK',records,request:locationRequestState(row,now),persistent:row.loc_persistent===true,consent:row.loc_consent||''};
}
