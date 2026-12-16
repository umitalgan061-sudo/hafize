import {deviceSummary,changeDevice,type DeviceAction} from './account-device-summary.ts';
// Redis stores account metadata, bounded audit events and hashed-key owner session recovery records.
import {nextLocationRequest,locationRequestState,type LocationRequestAction} from './location-request.ts';
import {randomUUID} from 'node:crypto';
import {readUpstashReply,sharedUpstashRestGuard} from './upstash-rest-guard.ts';
import {analyticsWindow, summarizeSample, eventFilter, SAMPLE_LIMIT, DAY} from './admin-analytics.ts';
import type {AuditSample} from './admin-analytics.ts';
const writeScript=`
local user=redis.call('HGET',KEYS[1],ARGV[1])
if not user and ARGV[2]=='' then return redis.error_reply('UNKNOWN_ACCOUNT') end
local profile=user and cjson.decode(user) or {sub=ARGV[1],created=tonumber(ARGV[3]),city=''}
if (ARGV[4]=='login' or ARGV[4]=='device.register') and profile.suspended==true then return redis.error_reply('ACCOUNT_SUSPENDED') end
if ARGV[2]~='' then profile.email=ARGV[2] end
if ARGV[4]=='location.update' then profile.city=ARGV[7] end
if ARGV[9]~=nil and ARGV[9]~='' then profile.ip=ARGV[9] end
if ARGV[10]~=nil and ARGV[10]~='' then profile.country=ARGV[10] end
if ARGV[11]~=nil and ARGV[11]~='' then profile.country_name=ARGV[11] end
if ARGV[12]~=nil and ARGV[12]~='' then profile.device=ARGV[12] end
profile.seen=tonumber(ARGV[3])
if (ARGV[4]=='login' or ARGV[4]=='device.register') and ARGV[13]~=nil and #ARGV[13]==64 then
 local installs=type(profile.installations)=='table' and profile.installations or {}
 local cutoff=profile.seen-2592000000
 for key,item in pairs(installs) do
   if type(item)~='table' or type(item.seen)~='number' or item.seen<=cutoff or item.seen>profile.seen then installs[key]=nil end
 end
 local item=installs[ARGV[13]] or {}; item.label=ARGV[12] or ''; item.seen=profile.seen; installs[ARGV[13]]=item
 local order={}
 for key,item in pairs(installs) do order[#order+1]={key=key,seen=item.seen} end
 table.sort(order,function(a,b) return a.seen>b.seen end)
 for i=33,#order do installs[order[i].key]=nil end
 profile.installations=installs
end
redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(profile))
redis.call('ZADD',KEYS[2],ARGV[3],ARGV[1])
local event=cjson.encode({id=ARGV[8],sub=ARGV[1],email=profile.email,time=profile.seen,event=ARGV[4],status=tonumber(ARGV[5]),ms=tonumber(ARGV[6]),device=(ARGV[4]=='login' and ARGV[12] or '')})
redis.call('ZADD',KEYS[3],ARGV[3],event)
redis.call('ZREMRANGEBYSCORE',KEYS[3],'-inf',profile.seen-2592000000)
redis.call('ZREMRANGEBYRANK',KEYS[3],0,-50001)
redis.call('EXPIRE',KEYS[3],2592000)
return 1`;
const readScript=`
if ARGV[2]=='events' then redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',tonumber(ARGV[3])-2592000000) end
local rows=redis.call('ZREVRANGE',KEYS[1],ARGV[1],tonumber(ARGV[1])+199)
if ARGV[2]=='users' and #rows>0 then rows=redis.call('HMGET',KEYS[2],unpack(rows)) end
return {redis.call('ZCARD',KEYS[1]),rows}`;
export function createMemberAuditStore(env:Record<string,string|undefined>,fetchImpl:typeof fetch=sharedUpstashRestGuard().transport){
  const url=env.UPSTASH_REDIS_REST_URL,token=env.UPSTASH_REDIS_REST_TOKEN;
  if(!url&&!token)return null;
  if(!url||!token||!/^https:\/\/[a-zA-Z0-9-]+\.upstash\.io\/?$/.test(url))throw Error('INVALID_ACCOUNT_STORE');
  const base='hafize:accounts:v1:',profiles=base+'profiles',users=base+'users',events=base+'events';
  async function cmd(args:(number|string)[]){
    // Routed through the shared Upstash circuit: quota pressure seen here pauses every store.
    // A network failure or timeout is the same outage as a 5xx: callers see ACCOUNT_STORE_UNAVAILABLE and keep failing closed.
    let response:Response;
    try{response=await fetchImpl(url!,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args)});}
    catch{throw Error('ACCOUNT_STORE_UNAVAILABLE');}
    let data:any;
    try{({data}=await readUpstashReply(response));}catch{throw Error('ACCOUNT_STORE_UNAVAILABLE');}
    if(!response.ok||!data||typeof data!=='object')throw Error('ACCOUNT_STORE_UNAVAILABLE');if(typeof data.error==='string'&&/\bACCOUNT_SUSPENDED\b/.test(data.error))throw Error('ACCOUNT_SUSPENDED');
    if(data.error||data.result==null)throw Error('ACCOUNT_STORE_UNAVAILABLE');
    return data.result;
  }
  // Owner recovery records are keyed by a hash of both authenticated browser credentials.
  // No raw session cookie is persisted. The original seven-day lifetime is never extended.
  async function saveOwnerSession(key:string,member:{sub:string;email:string;csrf:string;issuedAt:number}){
    const seconds=Math.floor((member.issuedAt+7*DAY-Date.now())/1000);
    if(!/^[a-f0-9]{64}$/.test(key)||seconds<=0||seconds>7*86400)throw Error('INVALID_OWNER_SESSION');
    await cmd(['SET',base+'owner-session:'+key,JSON.stringify(member),'EX',seconds]);
  }
  async function readOwnerSession(key:string){
    if(!/^[a-f0-9]{64}$/.test(key))return undefined;
    const value=await cmd(['EVAL',"return redis.call('GET',KEYS[1]) or ''",1,base+'owner-session:'+key]);
    if(typeof value!=='string'||!value)return undefined;
    const row=JSON.parse(value);
    if(typeof row.sub!=='string'||!/^[0-9]{1,64}$/.test(row.sub)||typeof row.email!=='string'||typeof row.csrf!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(row.csrf)||!Number.isSafeInteger(row.issuedAt)||row.issuedAt>Date.now()||row.issuedAt+7*DAY<=Date.now())return undefined;
    return {sub:row.sub as string,email:row.email as string,csrf:row.csrf as string,issuedAt:row.issuedAt as number};
  }
  async function deleteOwnerSession(key:string){
    if(/^[a-f0-9]{64}$/.test(key))await cmd(['DEL',base+'owner-session:'+key]);
  }
  async function record(sub:string,event:string,status:number,ms=0,email='',city='',geo?:{ip?:string;country?:string;countryName?:string;device?:string;installationId?:string}){
    const g=geo||{};
    await cmd(['EVAL',writeScript,3,profiles,users,events,sub,email,Date.now(),event,status,ms,city,randomUUID(),g.ip||'',g.country||'',g.countryName||'',g.device||'',/^[a-f0-9]{64}$/.test(g.installationId||'')?g.installationId!:'']);
  }
  async function touch(sub:string,geo:{ip?:string;country?:string;countryName?:string;device?:string}){
    await record(sub,'touch',200,0,'','',geo);
  }
  async function deviceAction(sub:string,ref:string,action:DeviceAction,body:Record<string,unknown>){
    for(let i=0;i<4;i++){
      const raw=await cmd(['EVAL',"return redis.call('HGET',KEYS[1],ARGV[1]) or ''",1,profiles,sub]) as string;
      if(!raw)return {code:'NOT_FOUND',request:null};
      const p=JSON.parse(raw),result=changeDevice(p.installations,ref,action,body,Date.now(),p.suspended===true);
      if(action==='get'||result.code!=='OK')return {code:result.code,request:result.request,persistent:result.persistent===true,consent:result.consent||''};
      const script="local raw=redis.call('HGET',KEYS[1],ARGV[1]); if not raw or raw~=ARGV[2] then return 0 end; local p=cjson.decode(raw); p.installations=cjson.decode(ARGV[3]); redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(p)); return 1";
      if(await cmd(['EVAL',script,1,profiles,sub,raw,JSON.stringify(result.records)])===1)return {code:result.code,request:result.request,persistent:result.persistent===true,consent:result.consent||''};
    }
    throw Error('DEVICE_CONFLICT');
  }
  async function locationRequest(sub:string,action:LocationRequestAction,at=0){
    for(let i=0;i<4;i++){
      const raw=await cmd(['EVAL',"return redis.call('HGET',KEYS[1],ARGV[1]) or ''",1,profiles,sub]) as string;
      if(!raw)return {code:'NOT_FOUND',request:null};
      const p=JSON.parse(raw),result=nextLocationRequest(p,action,at);
      if(action==='get'||result.code!=='OK')return result;
      const script="local raw=redis.call('HGET',KEYS[1],ARGV[1]); if not raw or raw~=ARGV[2] then return 0 end; local p=cjson.decode(raw); p.location_request_enabled=ARGV[3]=='1'; p.location_request_at=tonumber(ARGV[4]); p.location_request_state=ARGV[5]; redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(p)); return 1";
      if(await cmd(['EVAL',script,1,profiles,sub,raw,Number(result.request.enabled),result.request.at,result.request.state])===1)return result;
    }
    throw Error('LOCATION_REQUEST_CONFLICT');
  }
  async function locate(sub:string,lat:number,lng:number,accuracy:number){
    const script=`
      local raw=redis.call('HGET',KEYS[1],ARGV[1])
      if not raw then return 'NOT_FOUND' end
      local p=cjson.decode(raw)
      p.lat=tonumber(ARGV[2]);p.lng=tonumber(ARGV[3]);p.loc_acc=tonumber(ARGV[4]);p.loc_at=tonumber(ARGV[5]);p.loc_src='precise'
      redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(p))
      local event=cjson.encode({id=ARGV[6],sub=ARGV[1],email=p.email,time=tonumber(ARGV[5]),event='location.precise',status=200,ms=0})
      redis.call('ZADD',KEYS[2],tonumber(ARGV[5]),event)
      redis.call('ZREMRANGEBYRANK',KEYS[2],0,-50001)
      redis.call('EXPIRE',KEYS[2],2592000)
      return 'OK'`;
    return await cmd(['EVAL',script,2,profiles,events,sub,lat,lng,accuracy,Date.now(),randomUUID()]) as string;
  }
  async function clearLocation(sub:string){
    const script=`
      local raw=redis.call('HGET',KEYS[1],ARGV[1])
      if not raw then return 'NOT_FOUND' end
      local p=cjson.decode(raw)
      p.lat=nil;p.lng=nil;p.loc_acc=nil;p.loc_at=nil;p.loc_src=nil
      redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(p))
      return 'OK'`;
    return await cmd(['EVAL',script,1,profiles,sub]) as string;
  }
  async function policy(sub:string){
    const script=`local raw=redis.call('HGET',KEYS[1],ARGV[1])
      if not raw then return {0,0,0} end
      local p=cjson.decode(raw)
      return {1,p.suspended==true and 1 or 0,p.revokedAt or 0}`;
    const [exists,suspended,revokedAt]=await cmd(['EVAL',script,1,profiles,sub]) as number[];
    if(exists!==1)throw Error('UNKNOWN_ACCOUNT');
    return {suspended:suspended===1,revokedAt:Number(revokedAt)};
  }
  async function control(sub:string,action:'suspend'|'restore'|'revoke',ownerEmail:string){
    const script=`
      local raw=redis.call('HGET',KEYS[1],ARGV[1])
      if not raw then return 'NOT_FOUND' end
      local p=cjson.decode(raw)
      if string.lower(p.email)==string.lower(ARGV[3]) then return 'OWNER_PROTECTED' end
      local now=tonumber(ARGV[4])
      if ARGV[2]=='suspend' then p.suspended=true elseif ARGV[2]=='restore' then p.suspended=false end
      if ARGV[2]~='restore' then p.revokedAt=math.max(p.revokedAt or 0,now) end
      redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(p))
      local event=cjson.encode({id=ARGV[5],sub=ARGV[1],email=p.email,time=now,event='admin.'..ARGV[2],status=200,ms=0})
      redis.call('ZADD',KEYS[2],now,event)
      redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now-2592000000)
      redis.call('ZREMRANGEBYRANK',KEYS[2],0,-50001)
      redis.call('EXPIRE',KEYS[2],2592000)
      return 'OK'`;
    return await cmd(['EVAL',script,2,profiles,events,sub,action,ownerEmail,Date.now(),randomUUID()]) as string;
  }
  async function setLabels(sub:string,values:string[]){
    const script=`
      local raw=redis.call('HGET',KEYS[1],ARGV[1])
      if not raw then return 'NOT_FOUND' end
      local p=cjson.decode(raw)
      p.labels=cjson.decode(ARGV[2])
      if #p.labels==0 then p.labels=nil end
      redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(p))
      local now=tonumber(ARGV[3])
      local event=cjson.encode({id=ARGV[4],sub=ARGV[1],email=p.email,time=now,event='admin.labels',status=200,ms=0})
      redis.call('ZADD',KEYS[2],now,event)
      redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now-2592000000)
      redis.call('ZREMRANGEBYRANK',KEYS[2],0,-50001)
      redis.call('EXPIRE',KEYS[2],2592000)
      return 'OK'`;
    return await cmd(['EVAL',script,2,profiles,events,sub,JSON.stringify(values),Date.now(),randomUUID()]) as string;
  }
  async function setQuota(sub:string,limit:number){
    const script=`
      local raw=redis.call('HGET',KEYS[1],ARGV[1])
      if not raw then return 'NOT_FOUND' end
      local p=cjson.decode(raw)
      p.dailyLimit=tonumber(ARGV[2])
      redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(p))
      local now=tonumber(ARGV[3])
      local event=cjson.encode({id=ARGV[4],sub=ARGV[1],email=p.email,time=now,event='admin.quota',status=200,ms=0})
      redis.call('ZADD',KEYS[2],now,event)
      redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now-2592000000)
      redis.call('ZREMRANGEBYRANK',KEYS[2],0,-50001)
      redis.call('EXPIRE',KEYS[2],2592000)
      return 'OK'`;
    return await cmd(['EVAL',script,2,profiles,events,sub,limit,Date.now(),randomUUID()]) as string;
  }
  async function consumeQuota(sub:string){
    const script=`
      local raw=redis.call('HGET',KEYS[1],ARGV[1])
      if not raw then return 0 end
      local p=cjson.decode(raw)
      if p.suspended==true then return 0 end
      local day=tonumber(ARGV[2])
      local used=p.quotaDay==day and (p.dailyUsed or 0) or 0
      if used>=(p.dailyLimit or 100) then return 0 end
      p.quotaDay=day
      p.dailyUsed=used+1
      redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(p))
      return 1`;
    return await cmd(['EVAL',script,1,profiles,sub,Math.floor(Date.now()/DAY)])===1;
  }
  async function deleteAccount(sub:string,ownerEmail:string,expectedEmail:string){
    // Bounded by the existing 50,000-event retention limit. Decode before mutating.
    const script=`
      local raw=redis.call('HGET',KEYS[1],ARGV[1])
      if not raw then return 'NOT_FOUND' end
      local p=cjson.decode(raw)
      if string.lower(p.email)==string.lower(ARGV[2]) then return 'OWNER_PROTECTED' end
      if p.email~=ARGV[3] then return 'EMAIL_MISMATCH' end
      local rows=redis.call('ZRANGE',KEYS[3],0,-1)
      local matches={}
      for _,row in ipairs(rows) do
        local event=cjson.decode(row)
        if event.sub==ARGV[1] then matches[#matches+1]=row end
      end
      for _,row in ipairs(matches) do redis.call('ZREM',KEYS[3],row) end
      redis.call('ZREM',KEYS[2],ARGV[1])
      redis.call('HDEL',KEYS[1],ARGV[1])
      return 'OK'`;
    return await cmd(['EVAL',script,3,profiles,users,events,sub,ownerEmail,expectedEmail]) as string;
  }
  async function list(params:URLSearchParams){
    if(params.get('view')==='analytics'){
      const now=Date.now(),windows=analyticsWindow(now);
      const script=`
        redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',tonumber(ARGV[1])-2592000000)
        local counts={}
        for i=3,#ARGV,2 do counts[#counts+1]=redis.call('ZCOUNT',KEYS[1],ARGV[i],ARGV[i+1]) end
        return {counts,redis.call('ZREVRANGE',KEYS[1],0,tonumber(ARGV[2])-1)}`;
      const [counts,raw]=await cmd(['EVAL',script,1,events,now,SAMPLE_LIMIT,...windows.flatMap(w=>[w.start,w.end])]) as [number[],string[]];
      const sample=raw.map(s=>JSON.parse(s) as AuditSample);
      return {view:'analytics',trend:windows.map((w,i)=>({start:w.start,count:counts[i]||0})),...summarizeSample(sample),asOf:now};
    }
    if(params.get('view')==='summary'){
      const now=Date.now();
      const summaryScript=`
        redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',tonumber(ARGV[1])-2592000000)
        return {redis.call('ZCARD',KEYS[1]),redis.call('ZCOUNT',KEYS[1],tonumber(ARGV[1])-86400000,'+inf'),redis.call('ZCOUNT',KEYS[1],tonumber(ARGV[1])-604800000,'+inf'),redis.call('ZCARD',KEYS[2]),redis.call('ZCOUNT',KEYS[2],tonumber(ARGV[1])-86400000,'+inf')}`;
      const [total,active24h,active7d,events30d,events24h]=await cmd(['EVAL',summaryScript,2,users,events,now]) as number[];
      return {view:'summary',storage:'redis',users:total,active24h,active7d,events30d,events24h};
    }
    if(params.get('view')==='map'){
      const mapScript=`local subs=redis.call('ZREVRANGE',KEYS[1],0,199)
        if #subs==0 then return {} end
        return redis.call('HMGET',KEYS[2],unpack(subs))`;
      const target=(params.get('user')||'').slice(0,64);
      const raw=target?[await cmd(['EVAL',"return redis.call('HGET',KEYS[1],ARGV[1]) or ''",1,profiles,target]) as string]:await cmd(['EVAL',mapScript,2,users,profiles]) as string[];
      const rows=raw.filter(Boolean).map(s=>{const p=JSON.parse(s);return {sub:p.sub,email:p.email,city:p.city||'',country:p.country||'',country_name:p.country_name||'',device:p.device||'',lat:p.lat,lng:p.lng,loc_acc:p.loc_acc,loc_at:p.loc_at||0,loc_src:p.loc_src||'',seen:p.seen,deviceSummary:deviceSummary(p.installations),labels:Array.isArray(p.labels)?p.labels:[]};});
      rows.sort((a,b)=>((b.loc_at>0?1:0)-(a.loc_at>0?1:0))||(b.seen-a.seen));
      return {view:'map',rows,asOf:Date.now(),storage:'redis'};
    }
    const view=params.get('view')==='events'?'events':'users',sub=params.get('user')||'',q=(params.get('q')||'').slice(0,160).toLocaleLowerCase('tr');
    const filter=eventFilter(params), cutoff=Date.now()-filter.days*DAY;
    let cursor=Math.max(0,Math.min(1000000,Number.parseInt(params.get('offset')||'0',10)||0)), count=0;
    const rows=[];
    for(let i=0;i<5;i++){
      const [total,items]=await cmd(['EVAL',readScript,2,view==='users'?users:events,profiles,cursor,view,Date.now()]) as [number,string[]];
      count=total;
      for(const raw of items){
        cursor++;
        const row=JSON.parse(raw);
        if(view==='users'){row.deviceSummary=deviceSummary(row.installations);delete row.installations;row.locationRequest=locationRequestState(row);delete row.location_request_enabled;delete row.location_request_at;delete row.location_request_state;row.dailyLimit=row.dailyLimit??100;row.dailyUsed=row.quotaDay===Math.floor(Date.now()/DAY)?(row.dailyUsed??0):0;delete row.quotaDay;}
        if(view==='events'&&(row.time<cutoff||(filter.category&&Math.floor(row.status/100)!==filter.category)||(filter.type&&row.event!==filter.type)))continue;
        if((!sub||row.sub===sub)&&[row.email,row.city,row.country_name,row.event,...(view==='users'&&Array.isArray(row.labels)?row.labels:[])].some(s=>typeof s==='string'&&s.toLocaleLowerCase('tr').includes(q)))rows.push(row);
        if(rows.length===50)break;
      }
      if(rows.length===50||cursor>=total||items.length===0)break;
    }
    return {view,rows,total:count,nextOffset:cursor<count?cursor:null,storage:'redis'};
  }
  return {saveOwnerSession,readOwnerSession,deleteOwnerSession,deviceAction,record,touch,locate,clearLocation,locationRequest,list,policy,control,setLabels,setQuota,consumeQuota,deleteAccount};
}
