import {describe,it,expect} from 'vitest';
import {directoryOutageMessage} from './admin-directory-state.ts';
describe('owner directory failure state',()=>{
  it('permits independent owner modules for a verified directory outage',()=>{
    expect(directoryOutageMessage(503,{error:'DIRECTORY_UNAVAILABLE',reason:'quota'})).toContain('Upstash kotası dolu');
    expect(directoryOutageMessage(503,{error:'DIRECTORY_UNAVAILABLE'})).toContain('Hesap deposu geçici');
    expect(directoryOutageMessage(503,{error:'DIRECTORY_UNAVAILABLE',reason:'rate_limit'})).toContain('istek sınırına');
    expect(directoryOutageMessage(503,{error:'DIRECTORY_UNAVAILABLE',reason:'auth'})).toContain('kimlik doğrulaması');
  });
  it('never enables independent modules for authorization or session failures',()=>{
    for(const status of [200,401,403,429,500,502,504])expect(directoryOutageMessage(status,{error:'DIRECTORY_UNAVAILABLE'})).toBeNull();
    for(const body of [null,undefined,{},'DIRECTORY_UNAVAILABLE',{error:'ACCOUNT_SESSION_UNAVAILABLE'},{error:'ACCOUNT_POLICY_UNAVAILABLE'},{error:'UNKNOWN'}])expect(directoryOutageMessage(503,body)).toBeNull();
  });
  it('does not display arbitrary upstream detail',()=>{
    expect(directoryOutageMessage(503,{error:'DIRECTORY_UNAVAILABLE',reason:'sensitive upstream detail'})).not.toContain('sensitive');
  });
});
