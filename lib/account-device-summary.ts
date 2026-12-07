import {createHmac,randomBytes} from 'node:crypto';
export const DEVICE_RETENTION_MS=30*86400000;
export const DEVICE_LIMIT=32;
const COOKIE='__Host-hafize_installation';
export type DeviceKind='phone'|'computer'|'tablet'|'unknown';
export type DeviceRecord={kind:DeviceKind;label:string;seen:number};
export type DeviceSummary={phone:number;computer:number;tablet:number;unknown:number;total:number;recent:DeviceRecord[]};
export function deviceKind(label:string):DeviceKind{
 const kind=label.split(' · ')[0];
 return kind==='Telefon'?'phone':kind==='Bilgisayar'?'computer':kind==='Tablet'?'tablet':'unknown';
}
// Random first-party installation token; never fingerprint hardware or cross sites.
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
   entries.push([key,{kind:deviceKind(label),label,seen:row.seen}]);
  }
 }
 return Object.fromEntries(entries.sort((a,b)=>b[1].seen-a[1].seen).slice(0,DEVICE_LIMIT));
}
export function deviceSummary(value:unknown,now=Date.now()):DeviceSummary{
 const recent=Object.values(normalizedDeviceRecords(value,now)).sort((a,b)=>b.seen-a.seen);
 const result:DeviceSummary={phone:0,computer:0,tablet:0,unknown:0,total:recent.length,recent};
 for(const row of recent)result[row.kind]++;
 return result;
}
export function recordDevice(value:unknown,id:string,label:string,now=Date.now()){
 const records=normalizedDeviceRecords(value,now);
 if(/^[a-f0-9]{64}$/.test(id)){records[id]={kind:deviceKind(label),label:label.slice(0,80),seen:now};}
 return normalizedDeviceRecords(records,now);
}
