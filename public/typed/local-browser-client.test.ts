import {describe,it,expect,vi} from 'vitest';
import {createLocalBrowserClient,normalizeLocalPairingCode,LOCAL_BROWSER_ENDPOINT} from './local-browser-client.ts';
const pairing='a'.repeat(64),scope='b'.repeat(64),signal=new AbortController().signal;
const frame={mode:'remote-interactive',id:'12345678-1234-1234-1234-123456789012',url:'https://kentrehberi.ankara.bel.tr/',width:1100,height:800,seq:1,image:'/9j/AAAA'};
describe('local browser client',()=>{
 it('only sends pairing code to fixed loopback endpoint, omits cookies and rejects redirects',async()=>{
  const fetcher=vi.fn(async()=>Response.json({ok:true,protocol:1,mode:'local-companion'}));
  const local=createLocalBrowserClient(pairing,{fetcher,scope});
  await expect(local.probe(signal)).resolves.toBe(true);
  const args=fetcher.mock.calls[0] as unknown as [string,RequestInit];
  expect(args[0]).toBe(LOCAL_BROWSER_ENDPOINT);
  expect(args[1]).toMatchObject({credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',body:'{"op":"probe"}'});
  const headers=new Headers(args[1].headers);
  expect(headers.get('authorization')).toBe('Bearer '+pairing);
  expect(headers.get('x-browser-scope')).toBe(scope);
  local.dispose();
  await expect(local.probe(signal)).rejects.toMatchObject({code:'LOCAL_PAIRING_REQUIRED'});
  expect(fetcher).toHaveBeenCalledOnce();
 });
 it('validates pairing format and rejects unknown commands and foreign frames',async()=>{
  expect(normalizeLocalPairingCode('wrong')).toBeNull();
  expect(normalizeLocalPairingCode(' '+pairing.toUpperCase()+' ')).toBe(pairing);
  const fetcher=vi.fn(async()=>Response.json(frame));
  const local=createLocalBrowserClient(pairing,{fetcher,scope});
  await expect(local.request({op:'eval',code:'x'},signal)).rejects.toMatchObject({code:'BROWSER_REQUEST_INVALID'});
  expect(fetcher).not.toHaveBeenCalled();
  await expect(local.request({op:'open',url:frame.url},signal)).resolves.toEqual(frame);
  fetcher.mockResolvedValueOnce(Response.json({...frame,id:'99999999-1234-1234-1234-123456789012'}));
  await expect(local.request({op:'frame',id:frame.id},signal)).rejects.toMatchObject({code:'BROWSER_FRAME_INVALID'});
  fetcher.mockResolvedValueOnce(Response.json({...frame,url:'https://evil.example/' }));
  await expect(local.request({op:'open',url:frame.url},signal)).rejects.toMatchObject({code:'BROWSER_FRAME_INVALID'});
 });
 it('does not silently forward pairing or target to cloud after local connection failure',async()=>{
  const fetcher=vi.fn(async()=>{throw Error('connection refused');});
  const local=createLocalBrowserClient(pairing,{fetcher,scope});
  await expect(local.probe(signal)).rejects.toMatchObject({code:'LOCAL_BROWSER_UNREACHABLE'});
  expect(fetcher).toHaveBeenCalledOnce();
  expect((fetcher.mock.calls[0] as unknown as [string])[0]).toBe(LOCAL_BROWSER_ENDPOINT);
 });
});
