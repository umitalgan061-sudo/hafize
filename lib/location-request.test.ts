import {describe,it,expect} from 'vitest';
import {nextLocationRequest,locationRequestState,LOCATION_REQUEST_TTL,LOCATION_REQUEST_COOLDOWN} from './location-request.ts';
const now=1800000000000;
const enabled={location_request_enabled:1,location_request_at:0,location_request_state:'idle'};
const pending={...enabled,location_request_at:now,location_request_state:'pending'};
describe('optional location requests',()=>{
  it('defaults to disabled and requires opt-in',()=>{
    expect(locationRequestState({},now).state).toBe('disabled');
    expect(nextLocationRequest({},'request',0,now).code).toBe('REQUESTS_DISABLED');
    expect(nextLocationRequest({},'enable',0,now).request.enabled).toBe(true);
  });
  it('limits duplicate and repeated requests',()=>{
    expect(nextLocationRequest(enabled,'request',0,now).request).toEqual({enabled:true,at:now,state:'pending'});
    expect(nextLocationRequest(pending,'request',0,now+1).code).toBe('ALREADY_PENDING');
    expect(nextLocationRequest(pending,'request',0,now+LOCATION_REQUEST_TTL).code).toBe('REQUEST_COOLDOWN');
    expect(nextLocationRequest({...pending,location_request_state:'declined'},'request',0,now+LOCATION_REQUEST_COOLDOWN).code).toBe('OK');
  });
  it('allows decline and disabling without a location fix',()=>{
    expect(nextLocationRequest(pending,'decline',now,now+1).request.state).toBe('declined');
    expect(nextLocationRequest(pending,'disable',0,now+1).request).toEqual({enabled:false,at:now,state:'disabled'});
    expect(nextLocationRequest(pending,'decline',now+1,now+2).code).toBe('REQUEST_NOT_PENDING');
    expect(locationRequestState(pending,now+LOCATION_REQUEST_TTL).state).toBe('expired');
  });
  it('requires a fresh explicit share after request creation and blocks suspended accounts',()=>{
    expect(nextLocationRequest(pending,'shared',now,now+1).code).toBe('LOCATION_NOT_SHARED');
    expect(nextLocationRequest({...pending,loc_src:'precise',loc_at:now-1},'shared',now,now+1).code).toBe('LOCATION_NOT_SHARED');
    expect(nextLocationRequest({...pending,loc_src:'precise',loc_at:now+1},'shared',now,now+2).request.state).toBe('shared');
    expect(nextLocationRequest({...enabled,suspended:true},'request',0,now).code).toBe('ACCOUNT_SUSPENDED');
    expect(nextLocationRequest({...enabled,loc_src:'precise',loc_at:now-1000},'request',0,now).code).toBe('LOCATION_ALREADY_SHARED');
  });
});
