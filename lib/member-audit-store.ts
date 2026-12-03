// Redis stores account metadata and bounded audit events. Session credentials stay on the instance.
import {randomUUID} from 'node:crypto';
import {analyticsWindow, summarizeSample, eventFilter, SAMPLE_LIMIT, DAY} from './admin-analytics.ts';
import type {AuditSample} from './admin-analytics.ts';
const writeScript=`
local user=redis.call('HGET',KEYS[1],ARGV[1])
if not user and ARGV[2]=='' then return redis.error_reply('UNKNOWN_ACCOUNT') end
local profile=user and cjson.decode(user) or {sub=ARGV[1],created=tonumber(ARGV[3]),city=''}
if ARGV[4]=='login' and profile.suspended==true then return redis.error_reply('ACCOUNT_SUSPENDED') end
if ARGV[2]~='' then profile.email=ARGV[2] end
if ARGV[4]=='location.update' then profile.city=ARGV[7] end
profile.seen=tonumber(ARGV[3])
redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(profile))
redis.call('ZADD',KEYS[2],ARGV[3],ARGV[1])
local event=cjson.encode({id=ARGV[8],sub=ARGV[1],email=profile.email,time=profile.seen,event=ARGV[4],status=tonumber(ARGV[5]),ms=tonumber(ARGV[6])})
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
export function createMemberAuditStore(env:Record<string,string|undefined>){
  const url=env.UPSTASH_REDIS_REST_URL,token=env.UPSTASH_REDIS_REST_TOKEN;
  if(!url&&!token)return null;
  if(!url||!token||!/^https:\/\/[a-zA-Z0-9-]+\.upstash\.io\/?$/.test(url))throw Error('INVALID_ACCOUNT_STORE');
  const base='hafize:accounts:v1:',profiles=base+'profiles',users=base+'users',events=base+'events';
  async function cmd(args:(number|string)[]){
    const response=await fetch(url!,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args)});
    if(!response.ok)throw Error('ACCOUNT_STORE_UNAVAILABLE');
    const data=await response.json();if(typeof data.error==='string'&&/\bACCOUNT_SUSPENDED\b/.test(data.error))throw Error('ACCOUNT_SUSPENDED');
    if(data.error||data.result==null)throw Error('ACCOUNT_STORE_UNAVAILABLE');
    return data.result;
  }
  async function record(sub:string,event:string,status:number,ms=0,email='',city=''){
    await cmd(['EVAL',writeScript,3,profiles,users,events,sub,email,Date.now(),event,status,ms,city,randomUUID()]);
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
        if(view==='users'){row.dailyLimit=row.dailyLimit??100;row.dailyUsed=row.quotaDay===Math.floor(Date.now()/DAY)?(row.dailyUsed??0):0;delete row.quotaDay;}
        if(view==='events'&&(row.time<cutoff||(filter.category&&Math.floor(row.status/100)!==filter.category)||(filter.type&&row.event!==filter.type)))continue;
        if((!sub||row.sub===sub)&&[row.email,row.city,row.event,...(view==='users'&&Array.isArray(row.labels)?row.labels:[])].some(s=>typeof s==='string'&&s.toLocaleLowerCase('tr').includes(q)))rows.push(row);
        if(rows.length===50)break;
      }
      if(rows.length===50||cursor>=total||items.length===0)break;
    }
    return {view,rows,total:count,nextOffset:cursor<count?cursor:null,storage:'redis'};
  }
  return {record,list,policy,control,setLabels,setQuota,consumeQuota,deleteAccount};
}
