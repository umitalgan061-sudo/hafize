import {createNightlyMaintenanceStatus} from './nightly-maintenance-status.ts';
import {installationAtLogin,installationIdFromCookie,deviceRef,type DeviceAction} from './account-device-summary.ts';
import {projectSharedLocation} from './shared-location-view.ts';
import {createMemberStateCache} from './member-state-cache.ts';
import { createMemberAuditStore } from './member-audit-store.ts';
import { sharedUpstashRestGuard } from './upstash-rest-guard.ts';
import { createDurableAuditPolicy } from './durable-audit-policy.ts';
import {normalizeAccountLabels,normalizeSharedLocation} from './member-profile-fields.ts';
import { memberDirectory } from './member-directory.ts';
import { requestGeo } from './geo-locate.ts';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createGoogleOwnerAuth } from './google-owner-auth.ts';
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createSessionAuth } from './session-auth.ts';
import { createBearerPrincipalAuthenticator } from './server-auth.ts';
import { createRateLimiter } from './rate-limit.ts';
import { createSecurityEventLogger } from './security-observability.ts';
import { parseRuntimeConfig } from './runtime-config.ts';
import { SHELL_ASSETS } from '../public/sw-policy.ts';

// These are public build artifacts, never account data. Avoid account-store I/O
// on each asset request; keep navigation role redirects on healthy sessions.
const publicShellAssets = new Set<string>(SHELL_ASSETS.filter(path=>path!=='/'&&path!=='/index.html'));
publicShellAssets.add('/typed-build/sw.js');
publicShellAssets.add('/release.json');
function isPublicShellAsset(path:string):boolean {
  return publicShellAssets.has(path) || /^\/typed-build\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:js|css|woff2)$/.test(path);
}


declare global { var __HAFIZE_PRODUCTION_GUARD__: boolean | undefined; }

type RequestAuth = {
  readonly ok: boolean;
  readonly session?: boolean;
  readonly connector?: boolean;
  readonly subject?: string;
  readonly csrf?: string;
};

if (!globalThis.__HAFIZE_PRODUCTION_GUARD__) {
  globalThis.__HAFIZE_PRODUCTION_GUARD__ = true;

  const config=parseRuntimeConfig(process.env);
  const { host, authRequired: required, authToken: secret, connectorAuthToken: connectorToken, connectorAuthSubject: connectorSubject } = config;
  const google=createGoogleOwnerAuth({env:process.env,sessionSecret:secret});
  const auth = secret ? createSessionAuth({
    secret:google.googleOnly?createHmac('sha256',process.env.HAFIZE_GOOGLE_CLIENT_SECRET!.trim()).update('hafize-google-session-v1:'+secret).digest('hex'):secret,
    subject: config.authSubject,
    ttlSeconds: config.sessionTtlSeconds,
    secureCookie: config.cookieSecure
  }) : null;

  let accounts:ReturnType<typeof memberDirectory>|undefined;
  const directory=()=>accounts??=memberDirectory(resolve(process.env.HAFIZE_DATA_DIR||'data'));
  const audit=google.members&&google.configured?createMemberAuditStore(process.env):null;
  // Only freshly Google-verified owners may use a local-only session during a
  // durable store outage. Track hashes for sessions never written to Redis.
  const localOnlyOwnerSessions=new Map<string,number>();
  // Durable (Upstash) audit: successful polling no longer writes one EVAL per request,
  // which was the largest Upstash consumer (audit finding 1). Writes and failures are kept.
  const durableAudit=createDurableAuditPolicy();
  function ownerRecoveryKey(header:string|undefined,csrf:string|undefined){
    const token=header?.split(';').map(s=>s.trim()).find(s=>s.startsWith('__Host-hafize_account='))?.slice('__Host-hafize_account='.length);
    return token&&/^[a-f0-9]{64}$/.test(token)&&csrf?createHash('sha256').update('hafize-owner-recovery-v1:'+token+':'+csrf).digest('hex'):'';
  }
  async function account(req:IncomingMessage){
    if(!google.configured||!google.members||!req.headers.cookie?.includes('__Host-hafize_account='))return undefined;
    const local=directory().current(req.headers.cookie);
    if(local)return local;
    const owner=auth?.authenticate(req.headers);
    const key=owner?.ok?ownerRecoveryKey(req.headers.cookie,owner.csrf):'';
    if(!audit||!key)return undefined;
    const recovered=await audit.readOwnerSession(key);
    if(!recovered||!google.isOwner(recovered.sub,recovered.email))return undefined;
    return directory().restoreOwnerSession(req.headers.cookie,recovered);
  }
  const connectorAuth = connectorToken && connectorSubject
    ? createBearerPrincipalAuthenticator({ token: connectorToken, subject: connectorSubject })
    : null;

  // Schedule bearer clients retain their existing identity; browser sessions use
  // the same verified owner as chat. Never trust an owner supplied in a header.
  const scheduleAuth = (()=>{try{return createBearerPrincipalAuthenticator({token:process.env.HAFIZE_SCHEDULE_AUTH_TOKEN,subject:process.env.HAFIZE_SCHEDULE_AUTH_SUBJECT});}catch{return null;}})();
  const isSchedulePath=(path:string)=>path==='/api/schedules'||path.startsWith('/api/schedules/');
  const nightlyMaintenanceStatus=createNightlyMaintenanceStatus();
  const security = createSecurityEventLogger();
  const loginLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 5, maxConcurrent: 1, maxEntries: 5000 });
  const apiLimit = createRateLimiter({ windowMs: 60 * 1000, max: 120, maxConcurrent: 8, maxEntries: 20000 });
  // Member device panel reads only; any change for that member drops the entry (finding 2).
  const deviceStates = createMemberStateCache({ ttlMs: 60_000, maxEntries: 2000 });
  // Member suspension/revocation reads; suspend, restore, revoke and erasure drop the entry first (finding 4 quota).
  const memberPolicies = createMemberStateCache({ ttlMs: 30_000, maxEntries: 5000 });
  const chatLimit = createRateLimiter({ windowMs: 60 * 1000, max: 20, maxConcurrent: 2, maxEntries: 20000 });
  const localSessionId = createHash('sha256').update(randomUUID()).digest('hex');
  const http = createRequire(import.meta.url)('node:http') as { createServer: (...args: unknown[]) => unknown };
  const original = http.createServer;

  http.createServer = function patchedCreateServer(...args: unknown[]): unknown {
    const index = args.length - 1;
    const listener = args[index];
    if (typeof listener !== 'function') return original.apply(http, args);

    args[index] = async (req: IncomingMessage, res: ServerResponse) => {
      const path = pathOf(req.url);
      const requestId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'] : undefined;
      try {
        const event = security.record({ event: 'request.received', requestId, route: path, method: req.method, outcome: 'received' });
        res.setHeader('X-Hafize-Request-Id', event.requestId);
      } catch {}

      if (path === '/api/auth/google/start' && req.method === 'GET') return googleStart(req,res);
      if (path === '/api/auth/google/callback' && req.method === 'GET') return googleCallback(req,res);
      if (path === '/api/auth/login' && req.method === 'POST') return login(req, res);
      if (path === '/api/auth/logout' && req.method === 'POST') return logout(req, res);

      const publicRead=req.method==='GET'||req.method==='HEAD';
      const homeShell=publicRead&&(path==='/'||path==='/index.html');
      if(publicRead&&isPublicShellAsset(path))return listener(req,res);
      function unavailable(errorCode:'ACCOUNT_SESSION_UNAVAILABLE'|'ACCOUNT_POLICY_UNAVAILABLE') {
        // No cookie, identity, upstream error body or credential is logged.
        try{security.record({event:'account.store.unavailable',route:path,method:req.method,outcome:'unavailable',metadata:{reason:errorCode}});}catch{}
        // Private pages fail closed with an explanatory, self-retrying page instead of a silent
        // redirect: the owner must see why the Management Centre is not opening (audit finding 3).
        if(publicRead&&(path==='/admin.html'||path==='/member.html'))return outagePage(res,path);
        if(homeShell)return (listener as (request:IncomingMessage,response:ServerResponse)=>unknown)(req,res); // static HTML only; private API calls still fail closed
        res.setHeader('Retry-After','15');
        return send(res,503,{error:errorCode,...(path==='/api/auth/session'?{required:true,authenticated:false,csrf:'',googleEnabled:google.configured,keyEnabled:!google.googleOnly}: {})});
      }
      let member:Awaited<ReturnType<typeof account>>;
      try{member=await account(req);}catch{return unavailable('ACCOUNT_SESSION_UNAVAILABLE');}
      const admin=Boolean(member && google.isOwner(member.sub,member.email) && auth?.authenticate(req.headers).ok);
      if(member&&!google.isOwner(member.sub,member.email)){
        try{
          let state:{suspended:boolean;revokedAt:number};
          const cachedPolicy=audit?memberPolicies.get(member.sub,'policy') as typeof state|undefined:undefined;
          if(cachedPolicy)state=cachedPolicy;
          else if(audit){const token=memberPolicies.begin(member.sub);state=await audit.policy(member.sub);memberPolicies.set(member.sub,'policy',{suspended:state.suspended,revokedAt:state.revokedAt},token);}
          else state=directory().policy(member.sub);
          if(state.suspended||state.revokedAt>=member.issuedAt){
            res.setHeader('Set-Cookie',directory().logout(req.headers.cookie));
            if(path==='/api/auth/session')return send(res,200,{required:true,authenticated:false,csrf:'',googleEnabled:true,keyEnabled:false});
            return send(res,403,{error:state.suspended?'ACCOUNT_SUSPENDED':'SESSION_REVOKED'});
          }
        }catch{return unavailable('ACCOUNT_POLICY_UNAVAILABLE');}
      }
      if(path==='/api/auth/session' && req.method==='GET')return session(req,res,member);
      if(path==='/api/admin/nightly-maintenance'){
        if(!member)return deny(res);
        if(!admin||req.method!=='GET')return send(res,403,{error:'ADMIN_REQUIRED'});
        const allowance=apiLimit.check('admin-nightly:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        res.setHeader('Cache-Control','no-store');
        return send(res,200,await nightlyMaintenanceStatus());
      }
      if(path==='/api/admin/system'){
        if(!member)return deny(res);
        if(!admin||req.method!=='GET')return send(res,403,{error:'ADMIN_REQUIRED'});
        const allowance=apiLimit.check('admin-system:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        const memory=process.memoryUsage(),cpu=process.cpuUsage();
        return send(res,200,{uptimeSeconds:Math.floor(process.uptime()),rssBytes:memory.rss,heapUsedBytes:memory.heapUsed,heapTotalBytes:memory.heapTotal,cpuSeconds:(cpu.user+cpu.system)/1e6,storage:audit?'redis':'sqlite'});
      }
      if(path==='/api/admin/account-delete'){
        if(!member)return deny(res);
        const ownerSession=auth?.authenticate(req.headers);
        if(!admin||req.method!=='POST'||!ownerSession?.ok||!checkCsrf(req,ownerSession.csrf))return send(res,403,{error:'ADMIN_CSRF_REQUIRED'});
        const allowance=apiLimit.check('admin-delete:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        try{
          const {sub,email}=await readBody(req,1024);
          if(typeof sub!=='string'||!/^\d{1,64}$/.test(sub)||typeof email!=='string'||email.length>254)return send(res,400,{error:'INVALID_DELETE'});
          if(sub===member.sub||email.toLowerCase()===member.email.toLowerCase())return send(res,403,{error:'OWNER_PROTECTED'});
          const local=directory();
          deviceStates.invalidate(sub);memberPolicies.invalidate(sub);
          if(audit){
            const result=await audit.deleteAccount(sub,member.email,email);
            if(result!=='OK')return send(res,result==='OWNER_PROTECTED'?403:result==='NOT_FOUND'?404:409,{error:result});
            const localResult=local.deleteAccount(sub,member.email,email);
            if(localResult!=='OK'&&localResult!=='NOT_FOUND')return send(res,409,{error:'LOCAL_ERASURE_INCOMPLETE'});
            await audit.record(member.sub,'admin.delete',200);
          }else{
            const result=local.deleteAccount(sub,member.email,email);
            if(result!=='OK')return send(res,result==='OWNER_PROTECTED'?403:result==='NOT_FOUND'?404:409,{error:result});
          }
          local.record(member.sub,'admin.delete',200);
          return send(res,200,{ok:true,scope:'account-directory'});
        }catch{return send(res,503,{error:'DELETE_UNAVAILABLE'});}
      }
      if(path==='/api/admin/account-quota'){
        if(!member)return deny(res);
        const ownerSession=auth?.authenticate(req.headers);
        if(!admin||req.method!=='POST'||!ownerSession?.ok||!checkCsrf(req,ownerSession.csrf))return send(res,403,{error:'ADMIN_CSRF_REQUIRED'});
        const allowance=apiLimit.check('admin-quota:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        try{
          const {sub,limit}=await readBody(req,1024);
          if(typeof sub!=='string'||!/^\d{1,64}$/.test(sub)||typeof limit!=='number'||!Number.isInteger(limit)||limit<0||limit>10000)return send(res,400,{error:'INVALID_QUOTA'});
          if(sub===member.sub)return send(res,403,{error:'OWNER_PROTECTED'});
          const result=audit?await audit.setQuota(sub,limit):directory().setQuota(sub,limit);
          if(result!=='OK')return send(res,404,{error:'NOT_FOUND'});
          return send(res,200,{ok:true});
        }catch{return send(res,503,{error:'QUOTA_UNAVAILABLE'});}
      }
      if(path==='/api/admin/account-labels'){
        if(!member)return deny(res);
        const ownerSession=auth?.authenticate(req.headers);
        if(!admin||req.method!=='POST'||!ownerSession?.ok||!checkCsrf(req,ownerSession.csrf))return send(res,403,{error:'ADMIN_CSRF_REQUIRED'});
        const allowance=apiLimit.check('admin-labels:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        let body:Record<string,unknown>;
        try{body=await readBody(req,2048);}catch{return send(res,400,{error:'INVALID_LABELS'});}
        const values=normalizeAccountLabels(body.labels);
        if(typeof body.sub!=='string'||!/^\d{1,64}$/.test(body.sub)||values===null)return send(res,400,{error:'INVALID_LABELS'});
        try{
          const outcome=audit?await audit.setLabels(body.sub,values):directory().setLabels(body.sub,values);
          if(outcome==='NOT_FOUND')return send(res,404,{error:outcome});
          if(outcome!=='OK')return send(res,503,{error:'LABELS_UNAVAILABLE'});
          return send(res,200,{ok:true,labels:values});
        }catch{return send(res,503,{error:'LABELS_UNAVAILABLE'});}
      }
      if(path==='/api/admin/account-control'){
        if(!member)return deny(res);
        const ownerSession=auth?.authenticate(req.headers);
        if(!admin||req.method!=='POST'||!ownerSession?.ok||!checkCsrf(req,ownerSession.csrf))return send(res,403,{error:'ADMIN_CSRF_REQUIRED'});
        const allowance=apiLimit.check('admin-control:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        let body:Record<string,unknown>;
        try{body=await readBody(req,1024);}catch{return send(res,400,{error:'INVALID_CONTROL_REQUEST'});}
        const {sub,action}=body;
        if(typeof sub!=='string'||!/^\d{1,64}$/.test(sub)||!(action==='suspend'||action==='restore'||action==='revoke'))return send(res,400,{error:'INVALID_CONTROL_REQUEST'});
        if(sub===member.sub)return send(res,403,{error:'OWNER_PROTECTED'});
        try{
          deviceStates.invalidate(sub);memberPolicies.invalidate(sub);
          let outcome:string;
          try{outcome=audit?await audit.control(sub,action,member.email):directory().control(sub,action,member.email);}
          finally{memberPolicies.invalidate(sub);}
          if(outcome==='NOT_FOUND')return send(res,404,{error:outcome});
          if(outcome==='OWNER_PROTECTED')return send(res,403,{error:outcome});
          if(outcome!=='OK')return send(res,503,{error:'CONTROL_UNAVAILABLE'});
          return send(res,200,{ok:true});
        }catch{return send(res,503,{error:'CONTROL_UNAVAILABLE'});}
      }
      if(path==='/api/admin/directory'){
        if(!member)return deny(res);
        if(!admin || req.method!=='GET')return send(res,403,{error:'ADMIN_REQUIRED'});
        const allowance=apiLimit.check('directory:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        try{const query=new URL(req.url!,'http://localhost').searchParams;const result=audit?await audit.list(query):directory().list(query);return send(res,200,(result.view==='users'||result.view==='map')&&'rows' in result&&Array.isArray(result.rows)?{...result,rows:result.rows.map(row=>{const clean=projectSharedLocation({...row,loc_src:row['loc_src'],loc_at:row['loc_at'],lat:row['lat'],lng:row['lng'],loc_acc:row['loc_acc']});return {...clean,owner:typeof row.email==='string'&&row.email.toLowerCase()===member.email.toLowerCase()};})}:result);}
        catch{
          const pressure=audit?sharedUpstashRestGuard().status():null;
          const reason=pressure?.reason??'store_unavailable';
          const retryAfter=pressure?.pausedMs?Math.max(15,Math.ceil(pressure.pausedMs/1000)):15;
          try{security.record({event:'account.directory.unavailable',route:path,method:req.method,outcome:'unavailable',metadata:{reason}});}catch{}
          res.setHeader('Cache-Control','no-store');
          res.setHeader('Retry-After',String(retryAfter));
          return send(res,503,{error:'DIRECTORY_UNAVAILABLE',reason});
        }
      }
      // Migrate an existing authenticated browser without forcing another OAuth login.
      if(path==='/api/account/device-register'){
        if(!member)return deny(res);
        const own=auth?.authenticate(req.headers);
        if(req.method!=='POST'||!(checkCsrf(req,member.csrf)||(admin&&own?.ok&&checkCsrf(req,own.csrf))))return send(res,403,{error:'CSRF_REQUIRED'});
        const allowance=apiLimit.check('device-register:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        try{
          const installation=installationAtLogin(req.headers.cookie,member.sub,secret);
          const ref=deviceRef(installation.id);
          const existing=await (audit?audit.deviceAction(member.sub,ref,'get',{}):directory().deviceAction(member.sub,ref,'get',{}));
          if(existing.code==='NOT_FOUND'){
            deviceStates.invalidate(member.sub);
            const device=requestGeo(req).device;
            await audit?.record(member.sub,'device.register',200,0,'','',{device,installationId:installation.id});
            if(directory().registerDevice(member.sub,installation.id,device)!=='OK')return send(res,503,{error:'DEVICE_STORE_UNAVAILABLE'});
          }else if(existing.code!=='OK')return send(res,503,{error:'DEVICE_STORE_UNAVAILABLE'});
          res.setHeader('Set-Cookie',installation.cookie);
          res.setHeader('Cache-Control','no-store');
          return send(res,200,{ok:true});
        }catch{return send(res,503,{error:'DEVICE_STORE_UNAVAILABLE'});}
      }
      // Device-specific requests use a verified installation cookie, never a member-supplied target.
      if(path==='/api/admin/device'||path==='/api/account/device'){
        if(!member)return deny(res);
        const ownerRoute=path==='/api/admin/device',ownerSession=auth?.authenticate(req.headers);
        if(ownerRoute&&(!admin||req.method!=='POST'||!ownerSession?.ok||!checkCsrf(req,ownerSession.csrf)))return send(res,403,{error:'ADMIN_CSRF_REQUIRED'});
        if(!ownerRoute&&(!['GET','POST'].includes(req.method||'')||(req.method==='POST'&&!(checkCsrf(req,member.csrf)||(admin&&ownerSession?.ok&&checkCsrf(req,ownerSession.csrf))))))return send(res,403,{error:'MEMBER_CSRF_REQUIRED'});
        const allowance=apiLimit.check('device-settings:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        try{
          const body=req.method==='POST'?await readBody(req,1024):{};
          const sub=ownerRoute?body.sub:member.sub;
          const id=ownerRoute?'':installationIdFromCookie(req.headers.cookie,member.sub,secret);
          const ref=ownerRoute?body.ref:id?deviceRef(id):'';
          const action=req.method==='GET'?'get':body.action;
          if(typeof sub!=='string'||!/^\d{1,64}$/.test(sub)||typeof ref!=='string'||!/^[a-f0-9]{64}$/.test(ref))return send(res,400,{error:'DEVICE_NOT_REGISTERED'});
          if(typeof action!=='string'||!(ownerRoute?['tag','request']:['get','enable','disable','decline','shared','share','clear','share_persistent','refresh_persistent']).includes(action))return send(res,403,{error:'DEVICE_ACTION_DENIED'});
          if((action==='share_persistent'||action==='refresh_persistent')&&(ownerRoute||!admin||!ownerSession?.ok||!checkCsrf(req,ownerSession.csrf)))return send(res,403,{error:'OWNER_PERSISTENT_SHARE_REQUIRED'});
          // The administrator may request a one-time share from their own opted-in installation.
          // The device-side opt-in, request cooldown, CSRF and explicit share remain mandatory.
          if(action==='get'&&!ownerRoute){
            const cached=deviceStates.get(sub,ref) as {code:string}|undefined;
            if(cached){res.setHeader('Cache-Control','no-store');return send(res,200,{...cached,ref});}
          }
          const token=deviceStates.begin(sub);
          if(action!=='get')deviceStates.invalidate(sub);
          let result:Awaited<ReturnType<NonNullable<typeof audit>['deviceAction']>>;
          try{result=await (audit?audit.deviceAction(sub,ref,action as DeviceAction,body):directory().deviceAction(sub,ref,action as DeviceAction,body));}
          finally{if(action!=='get')deviceStates.invalidate(sub);}
          if(action==='get'&&!ownerRoute&&result.code==='OK')deviceStates.set(sub,ref,result,token);
          return send(res,result.code==='OK'?200:result.code==='NOT_FOUND'?404:409,!ownerRoute&&result.code==='OK'?{...result,ref}:{code:result.code,request:result.request});
        }catch{return send(res,503,{error:'DEVICE_STORE_UNAVAILABLE'});}
      }
      if(path==='/api/admin/location-request'||path==='/api/account/location-request'){
        if(!member)return deny(res);
        const ownerRoute=path==='/api/admin/location-request';
        const ownerSession=auth?.authenticate(req.headers);
        if(ownerRoute&&(!admin||req.method!=='POST'||!ownerSession?.ok||!checkCsrf(req,ownerSession.csrf)))return send(res,403,{error:'ADMIN_CSRF_REQUIRED'});
        if(!ownerRoute&&(admin||(!['GET','POST'].includes(req.method||''))||(req.method==='POST'&&!checkCsrf(req,member.csrf))))return send(res,403,{error:'MEMBER_CSRF_REQUIRED'});
        const allowance=apiLimit.check('location-request:'+member.sub);
        if(!allowance.ok)return rate(res,allowance.retryAfterSeconds);
        res.once('finish',allowance.release);res.once('close',allowance.release);
        try{
          const body=req.method==='POST'?await readBody(req,512):{};
          const sub=ownerRoute?body.sub:member.sub;
          const action=ownerRoute?'request':req.method==='GET'?'get':body.action;
          const at=body.at??0;
          if(typeof sub!=='string'||!/^\d{1,64}$/.test(sub)||(ownerRoute&&sub===member.sub)||typeof at!=='number'||!Number.isSafeInteger(at)||at<0)return send(res,400,{error:'INVALID_LOCATION_REQUEST'});
          if(action!=='request'&&action!=='get'&&action!=='enable'&&action!=='disable'&&action!=='decline'&&action!=='shared')return send(res,400,{error:'INVALID_LOCATION_REQUEST'});
          if(!ownerRoute&&action==='request')return send(res,403,{error:'ADMIN_REQUIRED'});
          const result=await (audit?audit.locationRequest(sub,action,at):directory().locationRequest(sub,action,at));
          return send(res,result.code==='OK'?200:result.code==='NOT_FOUND'?404:409,result);
        }catch{return send(res,503,{error:'LOCATION_REQUEST_UNAVAILABLE'});}
      }
      if(path==='/api/account/city'){
        if(!member)return deny(res);
        if(req.method!=='POST'||!checkCsrf(req,member.csrf))return send(res,403,{error:'CSRF_REQUIRED'});
        const decision=apiLimit.check('city:'+member.sub);
        if(!decision.ok)return rate(res,decision.retryAfterSeconds);
        res.once('finish',decision.release);res.once('close',decision.release);
        try{
          const {city}=await readBody(req,512);
          const location=normalizeSharedLocation(city);if(location===null)return send(res,400,{error:'INVALID_CITY'});
          await audit?.record(member.sub,'location.update',200,0,'',location);
          directory().city(member.sub,location);return send(res,200,{ok:true});
        }catch{return send(res,400,{error:'CITY_UPDATE_FAILED'});}
      }
      if(path==='/api/account/location'){
        // Precise coordinates arrive only from the member's own device, after the
        // browser location prompt is granted. CSRF-protected and rate-limited.
        if(!member)return deny(res);
        const ownerSession=auth?.authenticate(req.headers);
        if(req.method!=='POST'||!(checkCsrf(req,member.csrf)||(admin&&ownerSession?.ok&&checkCsrf(req,ownerSession.csrf))))return send(res,403,{error:'CSRF_REQUIRED'});
        const decision=apiLimit.check('location:'+member.sub);
        if(!decision.ok)return rate(res,decision.retryAfterSeconds);
        res.once('finish',decision.release);res.once('close',decision.release);
        try{
          const body=await readBody(req,512);
          if(body.clear===true){directory().clearLocation(member.sub);if(audit){try{const outcome=await audit.clearLocation(member.sub);if(outcome!=='OK'&&outcome!=='NOT_FOUND')return send(res,503,{error:'LOCATION_STORE_UNAVAILABLE'});}catch{return send(res,503,{error:'LOCATION_STORE_UNAVAILABLE'});}}return send(res,200,{ok:true,cleared:true});}
          const {lat,lng,accuracy}=body;
          if(typeof lat!=='number'||typeof lng!=='number'||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return send(res,400,{error:'INVALID_LOCATION'});
          const acc=typeof accuracy==='number'&&Number.isFinite(accuracy)&&accuracy>=0?Math.min(accuracy,1_000_000):0;
          const outcome=directory().locate(member.sub,lat,lng,acc);
          if(outcome!=='OK')return send(res,404,{error:'NOT_FOUND'});
          if(audit){try{if(await audit.locate(member.sub,lat,lng,acc)!=='OK'){directory().clearLocation(member.sub);return send(res,503,{error:'LOCATION_STORE_UNAVAILABLE'});}}catch{directory().clearLocation(member.sub);return send(res,503,{error:'LOCATION_STORE_UNAVAILABLE'});}}
          return send(res,200,{ok:true});
        }catch{return send(res,400,{error:'LOCATION_FAILED'});}
      }
      if(admin && path==='/member.html' && (req.method==='GET'||req.method==='HEAD'))return redirect(res,'/',[]);
      // The OAuth redirect may omit the Strict owner cookie on its first cross-site navigation.
      // An owner identity must be allowed to load the home shell; API access still requires authorization.
      if(member && !google.isOwner(member.sub,member.email) && (path==='/'||path==='/index.html'))return redirect(res,'/member.html',[]);
      if(member && !admin && path.startsWith('/api/') && path!=='/api/chat')return send(res,403,{error:'OWNER_ONLY'});
      if(member && path.startsWith('/api/') && protectedPath(path)){
        const start=Date.now();
        const event=path==='/api/chat'?'chat':path==='/api/agent/run'?'agent':platformPath(path)?'workspace':'api';
        const geo=requestGeo(req);
        res.once('finish',()=>{try{const ms=Date.now()-start;directory().record(member.sub,event,res.statusCode,ms);directory().touch(member.sub,geo);if(audit&&durableAudit.shouldWrite(member.sub,req.method,res.statusCode,Date.now()))void audit.record(member.sub,event,res.statusCode,ms,'','',geo).catch(()=>console.warn('account audit unavailable'));}catch{console.warn('account audit unavailable');}});
      }
      if (required && protectedPath(path)) {
        const current = member && !admin ? {ok:true,session:true,subject:'google:'+member.sub,csrf:member.csrf} : protectedAuth(req, path);
        if (!current.ok) return deny(res);
        if (current.session && !safeMethod(req.method) && !checkCsrf(req, current.csrf)) {
          return send(res, 403, { error: 'CSRF_REQUIRED' });
        }
        Object.defineProperty(req, '__hafizePrincipal', {
          value: Object.freeze({
            ownerId: current.subject || 'primary-user',
            sessionId: createHash('sha256').update(current.session ? current.csrf || '' : current.subject || 'connector').digest('hex')
          }),
          configurable: false,
          enumerable: false
        });
        const limiter = path === '/api/chat' || path === '/api/agent/run' ? chatLimit : apiLimit;
        const decision = limiter.check((current.subject || 'anonymous') + ':' + path);
        if (!decision.ok) return rate(res, decision.retryAfterSeconds);
        res.once('close', decision.release);
        res.once('finish', decision.release);
        if(member&&!admin&&path==='/api/chat'&&req.method==='POST'){
          try{
            const allowed=audit?await audit.consumeQuota(member.sub):directory().consumeQuota(member.sub);
            if(!allowed)return send(res,429,{error:'DAILY_CHAT_LIMIT'});
          }catch{return send(res,503,{error:'QUOTA_UNAVAILABLE'});}
        }
      } else if (!required && (['/api/agent/run','/api/chat','/api/skills/consent','/api/browser-agent/step'].includes(path) || platformPath(path)) && isLoopback(req)) {
        Object.defineProperty(req, '__hafizePrincipal', {
          value: Object.freeze({ ownerId: config.authSubject, sessionId: localSessionId }),
          configurable: false,
          enumerable: false
        });
        if (path === '/api/chat' || path === '/api/agent/run') {
          const decision = chatLimit.check('ip:' + remoteKey(req));
          if (!decision.ok) return rate(res, decision.retryAfterSeconds);
          res.once('close', decision.release);
          res.once('finish', decision.release);
        }
      } else if (!required && (path === '/api/chat' || path === '/api/agent/run')) {
        const decision = chatLimit.check('ip:' + remoteKey(req));
        if (!decision.ok) return rate(res, decision.retryAfterSeconds);
        res.once('close', decision.release);
        res.once('finish', decision.release);
      }
      // Full health detail (models, circuits, limits, budgets) is for the owner; anyone else
      // gets the short public view (audit finding 35). Members never reach here for /api/health.
      if (required && path === '/api/health') {
        Object.defineProperty(req, '__hafizeHealthScope', { value: admin ? 'owner' : 'public', configurable: false, enumerable: false });
      }

      return listener(req, res);
    };
    return original.apply(http, args);
  };

  // Everything the platform layer serves (memory, images, approvals, orchestrator, experts,
  // observability, backup, skills) is owner data: it always needs a principal.
  function platformPath(path: string): boolean {
    return ['/api/preferences','/api/conversations','/api/memory','/api/images','/api/uploads','/api/approvals','/api/actions','/api/orchestrator','/api/experts','/api/observability','/api/feedback','/api/learning','/api/benchmark','/api/backup','/api/emergency-stop','/api/task-results','/api/models/status','/api/nim-specialists','/api/documents','/api/files','/api/localhost','/api/screen','/api/install-info','/api/skills','/api/capabilities','/api/prompts','/api/self-portrait','/api/static-sites'].some((prefix) => path === prefix || path.startsWith(prefix + '/'));
  }
  function protectedPath(path: string): boolean {
    if (platformPath(path) || isSchedulePath(path)) return true;
    return ['/api/models','/api/agents','/api/chat','/api/agent/run','/api/browser-agent/step','/api/browser/cloud','/api/skills/consent','/api/connectors/canva/status','/api/connectors/gmail/status','/api/github/app/ci','/api/github/workspace','/api/github/workspace/directory','/api/github/workspace/compare','/api/github/workspace/commit','/api/github/workspace/pull','/api/github/workspace/write/approval','/api/github/workspace/write'].includes(path);
  }
  function isLoopback(req: IncomingMessage): boolean {
    const address = String(req.socket?.remoteAddress || '').toLowerCase();
    return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
  }
  function connectorPath(path: string): boolean {
    return path === '/api/agent/run' || path === '/api/connectors/canva/status' || path === '/api/connectors/gmail/status';
  }
  function pathOf(value: string | undefined): string {
    try { return new URL(value || '/', 'http://hafize.local').pathname; } catch { return '/'; }
  }
  function remoteKey(req: IncomingMessage): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (config.trustProxy && typeof forwarded === 'string') return forwarded.split(',')[0]!.trim().slice(0, 200);
    return String(req.socket?.remoteAddress || 'unknown').slice(0, 200);
  }
  function protectedAuth(req: IncomingMessage, path: string): RequestAuth {
    if (isSchedulePath(path) && scheduleAuth) {
      const result=scheduleAuth.authenticate({headers:req.headers});
      if(result.ok)return {ok:true,subject:result.principal.subject};
    }
    const sessionResult = auth?.authenticate(req.headers);
    if (sessionResult?.ok) return { ok: true, session: true, subject: sessionResult.principal.subject, csrf: sessionResult.csrf };
    if (connectorPath(path) && connectorAuth) {
      const result = connectorAuth.authenticate({ headers: req.headers });
      if (result.ok) return { ok: true, connector: true, subject: 'connector:' + result.principal.subject };
    }
    return { ok: false };
  }
  function checkCsrf(req: IncomingMessage, expected: string | undefined): boolean {
    const supplied = req.headers['x-hafize-csrf'];
    return typeof supplied === 'string' && typeof expected === 'string' && constantEqual(supplied, expected);
  }
  function constantEqual(a: string, b: string): boolean {
    const left=Buffer.from(a),right=Buffer.from(b);
    if(left.length!==right.length){const padded=Buffer.alloc(right.length);left.copy(padded,0,0,Math.min(left.length,right.length));timingSafeEqual(padded,right);return false;}
    return timingSafeEqual(left,right);
  }
  function safeMethod(method: string | undefined): boolean { return ['GET','HEAD','OPTIONS'].includes(method || ''); }
  function flag(value: unknown, fallback: boolean): boolean { return value == null || value === '' ? fallback : /^(1|true|yes|on)$/i.test(String(value).trim()); }
  function deny(res: ServerResponse): void { res.setHeader('WWW-Authenticate','Bearer realm="Hafize"'); send(res,401,{error:'AUTH_REQUIRED'}); }
  function rate(res: ServerResponse, seconds: number): void { res.setHeader('Retry-After',String(seconds)); send(res,429,{error:'RATE_LIMITED',retryAfterSeconds:seconds}); }
  function send(res: ServerResponse,status:number,body:unknown):void{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body));}
  async function readBody(req:IncomingMessage,max=8192):Promise<Record<string,unknown>>{const chunks:Buffer[]=[];let size=0;for await(const chunk of req){const data=Buffer.isBuffer(chunk)?chunk:Buffer.from(String(chunk));size+=data.length;if(size>max)throw new Error('BODY_TOO_LARGE');chunks.push(data);}const value=Buffer.concat(chunks).toString('utf8');return(value?JSON.parse(value):{}) as Record<string,unknown>;}
  function session(_req:IncomingMessage,res:ServerResponse,member:Awaited<ReturnType<typeof account>>):void{if(!required)return send(res,200,{required:false,authenticated:true,csrf:''});if(member && !google.isOwner(member.sub,member.email))return send(res,200,{required:true,authenticated:true,csrf:member.csrf,member:true,googleEnabled:true,keyEnabled:false});const current=auth?.authenticate(_req.headers);send(res,200,{required:true,authenticated:Boolean(current?.ok),csrf:current?.ok?current.csrf:'',admin:Boolean(current?.ok&&member&&google.isOwner(member.sub,member.email)),googleAccountVerificationRequired:Boolean(google.configured&&google.members&&((current?.ok&&!member)||(member&&google.isOwner(member.sub,member.email)&&!current?.ok))),googleEnabled:google.configured,keyEnabled:!google.googleOnly});}
  function outagePage(res:ServerResponse,path:string){
    const target=path==='/admin.html'?'/admin.html':'/member.html';
    const title=path==='/admin.html'?'Yönetim merkezi şu anda açılamıyor':'Hesap sayfası şu anda açılamıyor';
    const html='<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="20;url='+target+'"><title>Hafize</title>'
      +'<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f7f4ef;color:#222;padding:24px;box-sizing:border-box}main{max-width:460px}h1{font-size:1.3rem}p{line-height:1.55}a{display:inline-block;margin:8px 12px 0 0;padding:10px 16px;border-radius:12px;background:#c2410c;color:#fff;text-decoration:none;font-weight:600}a.secondary{background:transparent;color:#c2410c;border:1px solid #c2410c}@media (prefers-color-scheme:dark){body{background:#151515;color:#eee}}</style></head>'
      +'<body><main><h1>'+title+'</h1><p>Hafize hesap oturumunu şu anda doğrulayamıyor. Oturum deposu geçici olarak yanıt vermiyor ya da sunucu yeni uyanıyor. Hiçbir veri silinmedi; güvenlik nedeniyle bu sayfa doğrulama olmadan açılmıyor.</p>'
      +'<p>Sayfa 20 saniye sonra kendiliğinden yeniden denenecek.</p><a href="'+target+'">Tekrar dene</a><a class="secondary" href="/">Sohbete dön</a></main></body></html>';
    res.writeHead(503,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Retry-After':'15','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Hafize-Error':'ACCOUNT_SESSION_UNAVAILABLE'});
    res.end(html);
  }
  function redirect(res:ServerResponse,location:string,cookies:string[]){
    res.writeHead(303,{'Location':location,'Set-Cookie':cookies,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end();
  }
  function googleStart(req:IncomingMessage,res:ServerResponse){
    if(!required||!auth||!google.configured)return send(res,503,{error:'GOOGLE_NOT_CONFIGURED'});
    const decision=loginLimit.check('google-start:'+remoteKey(req));if(!decision.ok)return rate(res,decision.retryAfterSeconds);
    res.once('close',decision.release);res.once('finish',decision.release);
    try{const flow=google.start();redirect(res,flow.url,[flow.cookie]);}catch{send(res,503,{error:'GOOGLE_NOT_CONFIGURED'});}
  }
  async function googleCallback(req:IncomingMessage,res:ServerResponse){
    if(!required||!auth||!google.configured)return send(res,503,{error:'GOOGLE_NOT_CONFIGURED'});
    const decision=loginLimit.check('google-callback:'+remoteKey(req));if(!decision.ok)return rate(res,decision.retryAfterSeconds);
    res.once('close',decision.release);res.once('finish',decision.release);
    try{
      const query=new URL(req.url||'/', 'https://hafize.invalid').searchParams;
      if(query.has('error')||query.getAll('code').length!==1||query.getAll('state').length!==1)throw Error('GOOGLE_STATE_INVALID');
      const user=await google.complete({cookie:typeof req.headers.cookie==='string'?req.headers.cookie:'',code:query.get('code')||'',state:query.get('state')||''});
      const ownerToken=user.owner?auth.issueSession():'';
      const cookies=[google.clearCookie(),user.owner?auth.sessionCookieHeader(ownerToken):auth.clearCookieHeader()];
      if(google.members){
        const issuedAt=Date.now(),device=requestGeo(req).device;
        const installation=installationAtLogin(req.headers.cookie,user.sub,secret);
        let localOnly=false;
        try{await audit?.record(user.sub,'login',200,0,user.email,'',{device,installationId:installation.id});}
        catch(error){
          // Do not bypass member policy or an explicit denial. Google has just
          // verified the configured owner; SQLite must still successfully record login.
          if(!user.owner||!google.isOwner(user.sub,user.email)||!(error instanceof Error)||error.message!=='ACCOUNT_STORE_UNAVAILABLE')throw error;
          localOnly=true;
        }
        const accountCookie=directory().login(user,issuedAt,device,installation.id);
        cookies.push(installation.cookie);
        if(user.owner&&audit){
          const ownerSession=auth.verifySessionCookie(ownerToken),member=directory().current(accountCookie);
          const key=ownerSession.ok?ownerRecoveryKey(accountCookie,ownerSession.csrf):'';
          if(!key||!member)throw Error('OWNER_SESSION_STORE_FAILED');
          if(localOnly){
            const now=Date.now();
            for(const [hash,until] of localOnlyOwnerSessions)if(until<=now)localOnlyOwnerSessions.delete(hash);
            if(localOnlyOwnerSessions.size>=4096)throw Error('OWNER_SESSION_STORE_FAILED');
            localOnlyOwnerSessions.set(key,member.issuedAt+7*86400000);
            try{security.record({event:'account.owner.local_session',route:'/api/auth/google/callback',method:'GET',outcome:'degraded',metadata:{durableRecovery:false}});}catch{}
          }else await audit.saveOwnerSession(key,member);
        }
        cookies.push(accountCookie);directory().touch(user.sub,{device});
      }
      redirect(res,user.owner?'/':'/member.html',cookies);
    }catch(error){
      const denied=error instanceof Error&&['GOOGLE_ACCOUNT_DENIED','ACCOUNT_SUSPENDED'].includes(error.message);
      redirect(res,denied?'/?login_error=account':'/?login_error=google',[google.clearCookie()]);
    }
  }
  async function login(req:IncomingMessage,res:ServerResponse):Promise<void>{if(google.googleOnly)return send(res,403,{error:'GOOGLE_LOGIN_REQUIRED'});if(!auth)return send(res,503,{error:'AUTH_NOT_CONFIGURED'});const decision=loginLimit.check('login:'+remoteKey(req));if(!decision.ok)return rate(res,decision.retryAfterSeconds);res.once('close',decision.release);res.once('finish',decision.release);try{const body=await readBody(req);const header=Array.isArray(req.headers.authorization)?'':req.headers.authorization||'';const credential=typeof body.token==='string'?body.token:header.replace(/^Bearer\s+/i,'');if(!auth.verifyCredential(credential))return deny(res);const value=auth.issueSession();const current=auth.verifySessionCookie(value);res.setHeader('Set-Cookie',auth.sessionCookieHeader(value));send(res,200,{authenticated:true,csrf:current.ok?current.csrf:''});}catch(error){const tooLarge=error instanceof Error&&error.message==='BODY_TOO_LARGE';send(res,tooLarge?413:400,{error:tooLarge?'BODY_TOO_LARGE':'INVALID_JSON'});}}
  async function logout(req:IncomingMessage,res:ServerResponse):Promise<void>{
    let member:Awaited<ReturnType<typeof account>>;
    try{member=await account(req);}catch{return send(res,503,{error:'ACCOUNT_SESSION_UNAVAILABLE'});}
    if(member){
      const ownerSession=auth?.authenticate(req.headers);
      if(!checkCsrf(req,member.csrf)&&!(ownerSession?.ok&&checkCsrf(req,ownerSession.csrf)))return send(res,403,{error:'CSRF_REQUIRED'});
      if(audit&&google.isOwner(member.sub,member.email)&&ownerSession?.ok){
        const key=ownerRecoveryKey(req.headers.cookie,ownerSession.csrf);
        try{if(key&&!localOnlyOwnerSessions.has(key))await audit.deleteOwnerSession(key);}catch{return send(res,503,{error:'ACCOUNT_SESSION_UNAVAILABLE'});}
        if(key)localOnlyOwnerSessions.delete(key);
      }
      directory().record(member.sub,'logout',200);void audit?.record(member.sub,'logout',200).catch(()=>console.warn('account audit unavailable'));
      res.setHeader('Set-Cookie',[directory().logout(req.headers.cookie),auth!.clearCookieHeader()]);
      return send(res,200,{ok:true});
    }
    const current=auth?.authenticate(req.headers);if(required&&!current?.ok)return deny(res);if(current?.ok&&!checkCsrf(req,current.csrf))return send(res,403,{error:'CSRF_REQUIRED'});res.setHeader('Set-Cookie',auth?.clearCookieHeader()||'');send(res,200,{ok:true});}
}
