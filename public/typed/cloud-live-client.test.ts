import {describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createCloudLiveClient} from './cloud-live-client.ts';

const ID='0123456789abcdef0123456789abcdef0123';
const frame=(over:Record<string,unknown>={})=>({mode:'remote-interactive',id:ID,url:'https://example.com/',width:1100,height:800,seq:1,image:'/9j/AAAA',controller:'user',generation:1,approval:null,...over});
function setup(on=true){
  const post=vi.fn(async(body:Record<string,unknown>)=>{
    if(body.op==='close')return {closed:true};
    if(body.op==='control')return {controller:'agent',generation:2,approval:null};
    if(body.op==='open')return frame({url:'hafize:yeni-sekme'});
    return frame();
  });
  const probe=vi.fn(async()=>({ok:true,generalWeb:on}));
  return {post,probe,client:createCloudLiveClient({post,probe})};
}
const sig=()=>new AbortController().signal;

describe('cloud live tab client',()=>{
  it('stays off until the server says general web is on, and never posts before that',async()=>{
    const {post,client}=setup(false);
    expect(await client.probe(sig())).toBe(false);
    expect(client.canBrowseWeb()).toBe(false);
    await expect(client.shared.open(sig())).rejects.toMatchObject({code:'CLOUD_GENERAL_WEB_DISABLED'});
    expect(post).not.toHaveBeenCalled();
  });
  it('CBS-only probe accepts the agricultural app path and rejects every other host or path',async()=>{
    const ID='0123456789abcdef0123456789abcdef0123';
    const post=vi.fn(async(body:Record<string,unknown>)=>body.op==='open'?{mode:'remote-interactive',id:ID,url:'hafize:yeni-sekme',width:1100,height:800,seq:1,image:'/9j/AAAA',controller:'user',generation:1,approval:null}:{mode:'remote-interactive',id:ID,url:'https://cbs.ankara.bel.tr/tarimsalcbs/en/',width:1100,height:800,seq:1,image:'/9j/AAAA',controller:'user',generation:1,approval:null});
    const client=createCloudLiveClient({post,probe:async()=>({ok:true,generalWeb:false,cbsOnly:true})});
    expect(await client.probe(sig())).toBe(true);expect(client.canBrowseWeb()).toBe(true);
    await client.shared.open(sig());
    await client.shared.navigate(ID,'https://cbs.ankara.bel.tr/tarimsalcbs/en/',sig());
    for(const url of ['https://example.com/','https://cbs.ankara.bel.tr/','https://cbs.ankara.bel.tr/tarimsalcbs-evil/','http://cbs.ankara.bel.tr/tarimsalcbs/en/']){
      await expect(client.shared.navigate(ID,url,sig())).rejects.toMatchObject({code:'BROWSER_REQUEST_INVALID'});
    }
    expect(post).toHaveBeenCalledTimes(2);
  });
  it('a failed probe counts as off',async()=>{
    const client=createCloudLiveClient({post:vi.fn(),probe:async()=>{throw Object.assign(new Error('x'),{code:'CLOUD_BROWSER_OWNER_REQUIRED'});}});
    expect(await client.probe(sig())).toBe(false);
    expect(client.canExercise()).toBe(false);
  });
  it('opens only the empty tab and sends only public https addresses',async()=>{
    const {post,client}=setup();
    await client.probe(sig());
    expect(client).toMatchObject({engine:'cloud'});
    expect(client.maxTabs()).toBe(3);
    await client.shared.open(sig());
    expect(post.mock.calls[0]![0]).toEqual({op:'open',url:'hafize:yeni-sekme'});
    await client.shared.navigate(ID,'https://example.com/',sig());
    for(const bad of ['http://example.com/','https://localhost/','https://10.0.0.1/','javascript:alert(1)','https://intranet.corp/']){
      await expect(client.shared.navigate(ID,bad,sig())).rejects.toMatchObject({code:'BROWSER_REQUEST_INVALID'});
    }
    await expect(client.shared.frame('not-an-id',sig())).rejects.toMatchObject({code:'BROWSER_REQUEST_INVALID'});
    expect(post).toHaveBeenCalledTimes(2);
  });
  it('rejects a frame for another session or an invalid picture, and hides unknown errors',async()=>{
    const {post,client}=setup();
    await client.probe(sig());
    post.mockResolvedValueOnce(frame({id:'fedcba9876543210fedcba9876543210fedc'}));
    await expect(client.shared.frame(ID,sig())).rejects.toMatchObject({code:'BROWSER_FRAME_INVALID'});
    post.mockResolvedValueOnce(frame({image:'<svg>'}));
    await expect(client.shared.frame(ID,sig())).rejects.toMatchObject({code:'BROWSER_FRAME_INVALID'});
    post.mockRejectedValueOnce(Object.assign(new Error('x'),{code:'SOMETHING_INTERNAL /etc/passwd'}));
    await expect(client.shared.frame(ID,sig())).rejects.toMatchObject({code:'BROWSER_WORKER_FAILED'});
    post.mockRejectedValueOnce(Object.assign(new Error('x'),{code:'BROWSER_BUSY'}));
    await expect(client.shared.frame(ID,sig())).rejects.toMatchObject({code:'BROWSER_BUSY'});
  });
  it('checks control and close answers',async()=>{
    const {post,client}=setup();
    await client.probe(sig());
    expect(await client.shared.control(ID,'take',sig())).toMatchObject({controller:'agent'});
    expect(await client.shared.close(ID)).toEqual({closed:true});
    post.mockResolvedValueOnce({closed:false});
    await expect(client.shared.close(ID)).rejects.toMatchObject({code:'BROWSER_WORKER_FAILED'});
  });
  it('after dispose nothing is sent',async()=>{
    const {post,client}=setup();
    await client.probe(sig());
    client.dispose();
    expect(client.canBrowseWeb()).toBe(false);
    await expect(client.shared.open(sig())).rejects.toMatchObject({code:'CLOUD_GENERAL_WEB_DISABLED'});
    expect(post).not.toHaveBeenCalled();
  });
  it('the panel uses the cloud tab only as a fallback, and the server restates the command deadline',()=>{
    const panel=readFileSync(new URL('./browser-panel.ts',import.meta.url),'utf8');
    expect(panel).toMatch(/if\(localClient\?\.canBrowseWeb\(\)\)return localClient;\s*if\(cloudClient\?\.canBrowseWeb\(\)\)return cloudClient;/);
    const shell=readFileSync(new URL('./app-shell.ts',import.meta.url),'utf8');
    expect(shell).toMatch(/hafizeApi\.request\('\/api\/browser\/cloud',\{method:'POST'/);
    const server=readFileSync(new URL('../../lib/cloud-shared-browser.ts',import.meta.url),'utf8');
    expect(server).toMatch(/body\.op==='agent'\?\{\.\.\.body,expires:Date\.now\(\)\+12_000\}/);
    const route=readFileSync(new URL('../../server.ts',import.meta.url),'utf8');
    const at=route.indexOf("url.pathname==='/api/browser/cloud'");
    const block=route.slice(at,at+2500);
    expect(block.indexOf("req.method==='GET'")).toBeGreaterThan(block.indexOf('CLOUD_BROWSER_OWNER_REQUIRED'));
  });
});
