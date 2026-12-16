
import {describe,it,expect,vi} from 'vitest';
import {createModelServices} from './model-services.ts';
import {normalizeImageDimension} from './media-tools.ts';
describe('embedding provider isolation',()=>{
  it('does not mix cached NVIDIA vectors and local vectors during failover',async()=>{
    let fail=false;
    const fetchImpl=vi.fn(async (url,init)=>{
      const body=JSON.parse(String(init?.body));
      if(String(url).includes('/api/embed')) return new Response(JSON.stringify({embeddings:body.input.map(()=>[8,9,10])}));
      if(fail)return new Response('',{status:503});
      return new Response(JSON.stringify({data:body.input.map((_,index)=>({index,embedding:[1,2]}))}));
    });
    const service=createModelServices({apiKey:'test',chat:async()=>({}),local:{enabled:true,baseUrl:'http://127.0.0.1:11434',embedModel:'test-local'},fetchImpl:fetchImpl as typeof fetch});
    expect(await service.embed(['same'])).toEqual({vectors:[[1,2]],model:'nvidia/nemotron-3-embed-1b'});
    fail=true;
    expect(await service.embed(['same','new'])).toEqual({vectors:[[8,9,10],[8,9,10]],model:'local:test-local'});
    fail=false;
    expect(await service.embed(['same','new'])).toEqual({vectors:[[1,2],[1,2]],model:'nvidia/nemotron-3-embed-1b'});
  });
  it('rejects malformed vectors and does not cache them',async()=>{
    let valid=false;
    const fetchImpl=vi.fn(async()=>new Response(JSON.stringify({data:[{index:0,embedding:valid?[1,2]:[0,0]}]})));
    const service=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:fetchImpl as typeof fetch});
    expect(await service.embed(['x'])).toBeNull();
    valid=true;
    expect(await service.embed(['x'])).toEqual({vectors:[[1,2]],model:'nvidia/nemotron-3-embed-1b'});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('specialist service validation',()=>{
  it('classifies provider quota, credentials and transport separately without blind resubmission',async()=>{
    for (const [status,code] of [[429,'IMAGE_PROVIDER_RATE_LIMITED'],[401,'IMAGE_PROVIDER_AUTH_FAILED'],[503,'IMAGE_PROVIDER_UNAVAILABLE']] as const) {
      const fetchImpl=vi.fn(async()=>new Response('{}',{status}));
      const models=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:fetchImpl as typeof fetch});
      await expect(models.generateImage({prompt:'a calm office'})).rejects.toMatchObject({code});
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
    const models=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:async()=>{throw new DOMException('timeout','TimeoutError')}});
    await expect(models.generateImage({prompt:'a calm office'})).rejects.toMatchObject({code:'IMAGE_PROVIDER_TIMEOUT'});
  });
  it('uses the live hosted FLUX request contract',async()=>{const fetchImpl=vi.fn(async()=>new Response(JSON.stringify({artifacts:[{base64:Buffer.from([255,216,255,0]).toString('base64'),finishReason:'SUCCESS'}]})));const models=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:fetchImpl as typeof fetch});await models.generateImage({prompt:'a calm office',width:1024,height:1024,seed:7});const body=JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));expect(body).toMatchObject({prompt:'a calm office',width:1024,height:1024,cfg_scale:1,image:null,samples:1,steps:4});expect(body).not.toHaveProperty('mode');expect(body).not.toHaveProperty('seed');expect(normalizeImageDimension(512)).toBe(1024);expect(normalizeImageDimension(768)).toBe(1024);expect(normalizeImageDimension(1280)).toBe(1024);});
  it('does not mislabel a provider validation error as a rejected prompt',async()=>{const models=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:async()=>new Response(JSON.stringify({detail:[{loc:['body','width'],msg:'only 1024 is supported'}]}),{status:422})});await expect(models.generateImage({prompt:'a calm office'})).rejects.toMatchObject({code:'IMAGE_REQUEST_INVALID',providerDetail:'body.width: only 1024 is supported'});});
  it('makes no rerank request unless enabled and validates all result indices',async()=>{
    let bad=false;const fetchImpl=vi.fn(async()=>new Response(JSON.stringify({rankings:bad?[{index:1,logit:3},{index:1,logit:2}]:[{index:0,logit:1},{index:1,logit:3}]})));
    const base={apiKey:'test',chat:async()=>({}),fetchImpl:fetchImpl as typeof fetch};
    expect(await createModelServices(base).rerank('q',['a','b'])).toBeNull();expect(fetchImpl).not.toHaveBeenCalled();
    const models=createModelServices({...base,rerankEnabled:true});expect(await models.rerank('q',['a','b'])).toEqual([{index:1,logit:3},{index:0,logit:1}]);bad=true;expect(await models.rerank('q',['a','b'])).toBeNull();
  });
  it('does not falsely mark an unknown safety output as checked',async()=>{const models=createModelServices({apiKey:'test',chat:async()=>({choices:[{message:{content:'unexpected'}}]})});expect(await models.safetyCheck('test')).toMatchObject({checked:false});});
  it('rejects non-image bytes even if the upstream returned base64',async()=>{const models=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:async()=>new Response(JSON.stringify({artifacts:[{base64:Buffer.from('not image').toString('base64')}]}))});await expect(models.generateImage({prompt:'test'})).rejects.toThrow('IMAGE_GENERATION_INVALID_FORMAT');});
});

describe('image provider response bounds and provenance',()=>{
  it('rejects malformed JSON and invalid artifact envelopes',async()=>{
    for(const raw of ['not-json','null','{"artifacts":{}}']){
      const models=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:async()=>new Response(raw)});
      await expect(models.generateImage({prompt:'test'})).rejects.toMatchObject({code:'IMAGE_PROVIDER_INVALID_RESPONSE'});
    }
  });
  it('does not invent an upstream seed',async()=>{
    const models=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:async()=>new Response(JSON.stringify({artifacts:[{base64:Buffer.from([255,216,255,0]).toString('base64')}]}))});
    expect((await models.generateImage({prompt:'test',seed:42})).seed).toBe(0);
  });
});

it('distinguishes absent configuration from observed embedding success',async()=>{const missing=createModelServices({apiKey:'',chat:async()=>({})});expect(missing.embeddingsAvailable).toBe(false);expect(missing.embeddingStatus).toMatchObject({configured:false,state:'untested'});expect(await missing.embed(['x'])).toBeNull();expect(missing.embeddingStatus.state).toBe('unavailable');const service=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:async()=>Response.json({data:[{index:0,embedding:[1,2]}]})});expect(service.embeddingStatus.state).toBe('untested');await service.embed(['x']);expect(service.embeddingStatus).toMatchObject({state:'success',configured:true,model:'nvidia/nemotron-3-embed-1b'});});

it('uses 1B reranker only on explicit opt-in and keeps official URL fixed',async()=>{const transport=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>Response.json({rankings:[{index:0,logit:1},{index:1,logit:2}]}));const model=createModelServices({apiKey:'test',chat:async()=>({}),rerankEnabled:true,rerankModel:'nvidia/nemotron-3.5-rerank-1b',fetchImpl:transport});expect(await model.rerank('q',['a','b'])).toEqual([{index:1,logit:2},{index:0,logit:1}]);expect(transport.mock.calls[0]?.[0]).toBe('https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-1b/reranking');});

it('deduplicates embedding inputs within a request and preserves returned ordering',async()=>{const fetchImpl=vi.fn(async(_url,init)=>{const body=JSON.parse(String(init?.body));expect(body.input).toEqual(['a','b']);return Response.json({data:[{index:0,embedding:[1,2]},{index:1,embedding:[3,4]}]});});const service=createModelServices({apiKey:'test',chat:async()=>({}),fetchImpl:fetchImpl as typeof fetch});expect(await service.embed(['a','b','a'])).toEqual({model:'nvidia/nemotron-3-embed-1b',vectors:[[1,2],[3,4],[1,2]]});expect(fetchImpl).toHaveBeenCalledTimes(1);});


it('uses only the explicitly requested configured embedding model and never migrates through fallback',async()=>{const fetchImpl=vi.fn(async(url:RequestInfo|URL)=>String(url).includes('/api/embed')?Response.json({embeddings:[[8,9,10]]}):new Response('',{status:503}));const model=createModelServices({apiKey:'test',chat:async()=>({}),local:{enabled:true,baseUrl:'http://127.0.0.1:11434',embedModel:'local-model'},fetchImpl});expect(model.embeddingMigrationTarget).toBe('nvidia/nemotron-3-embed-1b');expect(await model.embed(['note'],{requiredModel:'nvidia/nemotron-3-embed-1b'})).toBeNull();expect(fetchImpl).toHaveBeenCalledTimes(1);expect(await model.embed(['note'],{requiredModel:'unconfigured'})).toBeNull();expect(fetchImpl).toHaveBeenCalledTimes(1);expect(await model.embed(['note'],{requiredModel:'local:local-model'})).toEqual({model:'local:local-model',vectors:[[8,9,10]]});expect(fetchImpl).toHaveBeenCalledTimes(2);});
