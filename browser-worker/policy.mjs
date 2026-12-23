import net from 'node:net';
import {isPublicAddress} from '../lib/web-tools.ts';
export const TARGET='kentrehberi.ankara.bel.tr';
export const WIDTH=1100,HEIGHT=800;
export const IDLE_MS=120000,SESSION_MS=600000;
const ROOTS=['ankara.bel.tr','arcgis.com','arcgisonline.com','esri.com','openstreetmap.org','googleapis.com','gstatic.com'];
export function allowedHost(value){
 if(typeof value!=='string'||value.length>253||! /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value)||net.isIP(value))return false;
 return ROOTS.some(root=>value===root||value.endsWith('.'+root));
}
export function allowedIp(address){
 // Only pinned public IPv4 connections; no IPv6 translation or metadata endpoints.
 return net.isIP(address)===4&&isPublicAddress(address)&&!/^192\.0\.0\.|^192\.88\.99\.|^198\.18\.|^198\.19\./.test(address);
}
// Optional, process-local exception. Only an independently approved exact
// RFC1918 IPv4 for the fixed map hostname is supported, never a CIDR or wildcard.
export function privateMapPin(value){
 if(typeof value!=='string'||net.isIP(value)!==4)return null;
 const [a,b]=value.split('.').map(Number);
 return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)?value:null;
}
export function privateMapUrl(url){
 return url instanceof URL&&url.protocol==='https:'&&url.hostname===TARGET&&!url.port&&!url.username&&!url.password;
}
export function approvedMapAddress(host,records,pin){
 if(!Array.isArray(records)||!records.length)return null;
 // When explicitly configured, require the DNS answers to remain exactly
 // the approved address. Mixed answers or changed DNS fail closed.
 if(host===TARGET&&pin)return privateMapPin(pin)===pin&&records.every(r=>r.family===4&&r.address===pin)?pin:null;
 return records.every(r=>r.family===4&&allowedIp(r.address))?records[0].address:null;
}
export const CBS_HOST='cbs.ankara.bel.tr';
/** The owner-only CBS browser is limited to the public agricultural application path. */
export function cbsWebUrl(value){
 if(typeof value!=='string'||value.length>2048||/[\\u0000-\\u0020\\u007f\\\\]/.test(value))return null;
 try{
  const u=new URL(value);
  if(u.protocol!=='https:'||u.hostname!==CBS_HOST||u.port||u.username||u.password)return null;
  if(u.pathname!=='/tarimsalcbs'&&!u.pathname.startsWith('/tarimsalcbs/'))return null;
  return u.href;
 }catch{return null;}
}
export function targetUrl(value){
 if(typeof value!=='string'||value.length>2048||/[\u0000-\u0020\u007f\\]/.test(value))return null;
 try{const u=new URL(value);return u.protocol==='https:'&&u.hostname===TARGET&&!u.port&&!u.username&&!u.password?u.href:null;}catch{return null;}
}
// General web (local companion only, behind its own flag): any DNS name
// that is not an IP literal or a local/intranet suffix. The proxy still pins
// each connection to a resolved public IPv4 address, so a name that resolves
// to a private, loopback, link-local or metadata address is refused.
const LOCAL_SUFFIX=/(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|home\.arpa|localdomain)$/;
export function publicWebHost(value){
 return typeof value==='string'&&value.length<=253&&/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(value)&&!net.isIP(value)&&!LOCAL_SUFFIX.test(value);
}
export function publicWebUrl(value){
 if(typeof value!=='string'||value.length>2048||/[\u0000-\u0020\u007f\\]/.test(value))return null;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&publicWebHost(u.hostname)?u.href:null;}catch{return null;}
}
export function connectTarget(value,{generalWeb=false}={}){
 if(typeof value!=='string'||!value.endsWith(':443'))return null;
 const host=value.slice(0,-4).toLowerCase();return allowedHost(host)||generalWeb&&publicWebHost(host)?host:null;
}
const exact=(o,keys)=>Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export const LOCAL_TEXT_KEYS=Object.freeze({Tab:9,Enter:13,Backspace:8,Delete:46,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,Home:36,End:35,Escape:27});
export function inputAction(o,allowKeyboard=false){
 if(!o||typeof o!=='object'||Array.isArray(o))return null;
 if(allowKeyboard&&o.kind==='text'&&exact(o,['kind','text'])&&typeof o.text==='string'&&o.text.length>0&&o.text.length<=512&&!/[\u0000-\u001f\u007f]/.test(o.text))return o;
 if(allowKeyboard&&o.kind==='key'&&exact(o,['kind','key'])&&typeof o.key==='string'&&Object.hasOwn(LOCAL_TEXT_KEYS,o.key))return o;
 const point=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<WIDTH&&y>=0&&y<HEIGHT;
 if(o.kind==='click'&&exact(o,['kind','x','y'])&&point(o.x,o.y))return o;
 if(o.kind==='wheel'&&exact(o,['kind','x','y','delta'])&&point(o.x,o.y)&&Number.isFinite(o.delta)&&Math.abs(o.delta)<=1200&&o.delta!==0)return o;
 if(o.kind==='drag'&&exact(o,['kind','x','y','toX','toY'])&&point(o.x,o.y)&&point(o.toX,o.toY))return o;
 return null;
}
export function validScope(value){return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);}
export function validId(value){return typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);}
