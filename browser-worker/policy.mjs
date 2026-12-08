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
export function targetUrl(value){
 if(typeof value!=='string'||value.length>2048||/[\u0000-\u0020\u007f\\]/.test(value))return null;
 try{const u=new URL(value);return u.protocol==='https:'&&u.hostname===TARGET&&!u.port&&!u.username&&!u.password?u.href:null;}catch{return null;}
}
export function connectTarget(value){
 if(typeof value!=='string'||!value.endsWith(':443'))return null;
 const host=value.slice(0,-4).toLowerCase();return allowedHost(host)?host:null;
}
const exact=(o,keys)=>Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function inputAction(o){
 if(!o||typeof o!=='object'||Array.isArray(o))return null;
 const point=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<WIDTH&&y>=0&&y<HEIGHT;
 if(o.kind==='click'&&exact(o,['kind','x','y'])&&point(o.x,o.y))return o;
 if(o.kind==='wheel'&&exact(o,['kind','x','y','delta'])&&point(o.x,o.y)&&Number.isFinite(o.delta)&&Math.abs(o.delta)<=1200&&o.delta!==0)return o;
 if(o.kind==='drag'&&exact(o,['kind','x','y','toX','toY'])&&point(o.x,o.y)&&point(o.toX,o.toY))return o;
 return null;
}
export function validScope(value){return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);}
export function validId(value){return typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);}
