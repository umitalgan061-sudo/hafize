export const LOCATION_REQUEST_TTL=30*60*1000;
export const LOCATION_REQUEST_COOLDOWN=24*60*60*1000;
export const LOCATION_REQUEST_STATES=['idle','pending','declined','shared','expired','disabled'] as const;
export type LocationRequestState=typeof LOCATION_REQUEST_STATES[number];
export type LocationRequestAction='get'|'enable'|'disable'|'request'|'decline'|'shared';
export type LocationRequest={enabled:boolean;at:number;state:LocationRequestState};
export type LocationRequestProfile={location_request_enabled?:unknown;location_request_at?:unknown;location_request_state?:unknown;loc_at?:unknown;loc_src?:unknown;suspended?:unknown};
export function locationRequestState(p:LocationRequestProfile,now=Date.now()):LocationRequest{
  const enabled=p.location_request_enabled===1||p.location_request_enabled===true;
  const at=Number(p.location_request_at)||0;
  const raw=p.location_request_state;
  const state:LocationRequestState=enabled?(raw==='pending'&&(now-at>=LOCATION_REQUEST_TTL||at>now)?'expired':LOCATION_REQUEST_STATES.includes(raw as LocationRequestState)?raw as LocationRequestState:'idle'):'disabled';
  return {enabled,at,state};
}
export function nextLocationRequest(p:LocationRequestProfile,action:LocationRequestAction,at:number,now=Date.now()):{code:string;request:LocationRequest}{
  const current=locationRequestState(p,now);
  const fail=(code:string)=>({code,request:current});
  if(action==='get')return {code:'OK',request:current};
  if(action==='enable')return {code:'OK',request:{...current,enabled:true,state:current.enabled?current.state:'idle' as const}};
  if(action==='disable')return {code:'OK',request:{...current,enabled:false,state:'disabled' as const}};
  if(!current.enabled)return fail('REQUESTS_DISABLED');
  if(action==='request'){
    if(p.suspended)return fail('ACCOUNT_SUSPENDED');
    if(current.state==='pending')return fail('ALREADY_PENDING');
    if(current.at>0&&now-current.at<LOCATION_REQUEST_COOLDOWN)return fail('REQUEST_COOLDOWN');
    if(p.loc_src==='precise'&&Number(p.loc_at)>0&&now-Number(p.loc_at)<15*60*1000)return fail('LOCATION_ALREADY_SHARED');
    return {code:'OK',request:{enabled:true,at:now,state:'pending' as const}};
  }
  if(current.state!=='pending'||current.at!==at)return fail('REQUEST_NOT_PENDING');
  if(action==='shared'&&(p.loc_src!=='precise'||!Number.isFinite(Number(p.loc_at))||Number(p.loc_at)<current.at||Number(p.loc_at)>now))return fail('LOCATION_NOT_SHARED');
  return {code:'OK',request:{...current,state:action==='shared'?'shared' as const:'declined' as const}};
}
