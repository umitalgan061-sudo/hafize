export const SHARED_LOCATION_MAX_AGE_MS=15*60*1000;
type SharedLocationFields={loc_src?:unknown;loc_at?:unknown;lat?:unknown;lng?:unknown;loc_acc?:unknown};
export function projectSharedLocation<T extends SharedLocationFields>(row:T,now=Date.now(),maxAge=SHARED_LOCATION_MAX_AGE_MS){
  const {lat,lng,loc_at:at,loc_src:source}=row;
  if(source==='precise'&&typeof at==='number'&&Number.isFinite(at)&&at>0&&at<=now&&now-at<=maxAge&&typeof lat==='number'&&Number.isFinite(lat)&&Math.abs(lat)<=90&&typeof lng==='number'&&Number.isFinite(lng)&&Math.abs(lng)<=180)return row;
  return {...row,lat:null,lng:null,loc_acc:null,loc_at:0,loc_src:''};
}
