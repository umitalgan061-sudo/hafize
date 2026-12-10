export const GEO_FRESH_MS=15*60*1000;
type SharedPoint={loc_src?:unknown;lat?:unknown;lng?:unknown;loc_at?:unknown;loc_persistent?:unknown};
export function isFreshSharedPoint(row:SharedPoint,now=Date.now()){
  const t=typeof row.loc_at==='number'?row.loc_at:typeof row.loc_at==='string'?Date.parse(row.loc_at):NaN;
  return row.loc_src==='precise'&&typeof row.lat==='number'&&Number.isFinite(row.lat)&&Math.abs(row.lat)<=90&&typeof row.lng==='number'&&Number.isFinite(row.lng)&&Math.abs(row.lng)<=180&&Number.isFinite(t)&&t<=now&&now-t<=GEO_FRESH_MS;
}
export function isDisplayableSharedPoint(row:SharedPoint,now=Date.now()){
 if(isFreshSharedPoint(row,now))return true;
 if(row.loc_persistent!==true)return false;
 const t=typeof row.loc_at==='number'?row.loc_at:NaN;
 return Number.isFinite(t)&&t>0&&t<=now&&now-t<=30*86400000&&isFreshSharedPoint(row,t);
}
export function centeredGeoViewport(lng:number,lat:number,width:number){
  const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
  const w=clamp(width,.25,360),h=w/2;
  return {x:clamp(lng+180-w/2,0,360-w),y:clamp(90-lat-h/2,0,180-h),w,h};
}
