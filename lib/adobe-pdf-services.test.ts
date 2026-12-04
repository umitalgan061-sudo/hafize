import {describe,it,expect,vi} from 'vitest';
import {createAdobePdfServices} from './adobe-pdf-services.ts';
const env={PDF_SERVICES_CLIENT_ID:'id',PDF_SERVICES_CLIENT_SECRET:'secret'};
const file={name:'test.pdf',data:Buffer.from('%PDF-1.4\nmock').toString('base64')};
const js=(value:unknown,init?:ResponseInit)=>new Response(JSON.stringify(value),init);
describe('Adobe PDF Services',()=>{
  it('fails closed without credentials or upload consent',async()=>{
    const mock=vi.fn();
    const service=createAdobePdfServices({env:{},fetchImpl:mock as typeof fetch});
    await expect(service.verify()).rejects.toMatchObject({code:'ADOBE_NOT_CONFIGURED'});
    await expect(service.run({operation:'compress',files:[file]})).rejects.toMatchObject({code:'ADOBE_UPLOAD_CONSENT_REQUIRED'});
    expect(mock).not.toHaveBeenCalled();
  });
  it('uploads, submits, polls and downloads without sending credentials to storage',async()=>{
    const mock=vi.fn().mockResolvedValueOnce(js({access_token:'token',expires_in:3600}))
      .mockResolvedValueOnce(js({assetID:'asset',uploadUri:'https://bucket.s3.amazonaws.com/input'}))
      .mockResolvedValueOnce(new Response(null,{status:200}))
      .mockResolvedValueOnce(new Response(null,{status:201,headers:{location:'https://pdf-services.adobe.io/operation/compresspdf/id/status'}}))
      .mockResolvedValueOnce(js({status:'done',asset:{downloadUri:'https://bucket.s3.amazonaws.com/output'}}))
      .mockResolvedValueOnce(new Response('%PDF-1.4\noutput'));
    const service=createAdobePdfServices({env,fetchImpl:mock as typeof fetch,pollDelayMs:0});
    const output=await service.run({operation:'compress',files:[file],consent:true});
    expect(output.bytes.toString()).toBe('%PDF-1.4\noutput');
    expect(mock.mock.calls[2][1].headers).toEqual({'content-type':'application/pdf'});
    expect(mock.mock.calls[5][1].headers).toBeUndefined();
    expect(JSON.parse(mock.mock.calls[3][1].body)).toEqual({assetID:'asset'});
  });
  it('rejects upstream redirect or non-storage target before uploading',async()=>{
    const mock=vi.fn().mockResolvedValueOnce(js({access_token:'token'})).mockResolvedValueOnce(js({assetID:'asset',uploadUri:'https://example.com/collect'}));
    const service=createAdobePdfServices({env,fetchImpl:mock as typeof fetch});
    await expect(service.run({operation:'compress',files:[file],consent:true})).rejects.toMatchObject({code:'ADOBE_INVALID_ASSET_URL'});
    expect(mock).toHaveBeenCalledTimes(2);
  });
});
