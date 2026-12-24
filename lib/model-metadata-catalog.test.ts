import {describe,expect,it,vi} from 'vitest';
import {
  createModelMetadataCatalog,
  decodeModelsDevMetadata,
  MODEL_METADATA_SOURCE,
  MODEL_METADATA_TTL_MS
} from './model-metadata-catalog.ts';

const fixture={
  nvidia:{
    id:'nvidia',
    name:'NVIDIA',
    models:{
      'nemotron-3.5-bolt-e4b':{
        id:'nemotron-3.5-bolt-e4b',
        limit:{context:262144,input:250000,output:32768},
        modalities:{input:['text','image/jpeg','application/pdf','audio/*'],output:['text']},
        reasoning:true,
        reasoning_options:[{type:'effort',values:['low','medium','high']}],
        tool_call:true,
        structured_output:true,
        cost:{input:0,output:0}
      },
      'nemotron-retired':{id:'nemotron-retired',status:'deprecated'}
    }
  },
  openrouter:{
    id:'openrouter',
    name:'OpenRouter',
    models:{
      'deepseek/deepseek-v4':{
        id:'deepseek/deepseek-v4',
        limit:{context:1000000,output:64000},
        modalities:{input:['text','image','audio','video'],output:['text']},
        reasoning:true,
        reasoning_options:[{type:'toggle'},{type:'effort',values:['low','high','max']}],
        tool_call:true
      }
    }
  }
};

describe('models.dev capability metadata',()=>{
  it('decodes serving IDs, context, output, modalities, reasoning and tool capabilities without cost',()=>{
    const decoded=decodeModelsDevMetadata(fixture);
    const bolt=decoded.models.get('nvidia/nemotron-3.5-bolt-e4b');
    expect(decoded.providerCount).toBe(2);
    expect(bolt).toMatchObject({
      id:'nemotron-3.5-bolt-e4b',
      contextWindow:262144,
      inputLimit:250000,
      maxOutput:32768,
      inputModalities:['text','image/jpeg','application/pdf','audio/*'],
      outputModalities:['text'],
      reasoning:true,
      reasoningEfforts:['low','medium','high'],
      toolCall:true,
      structuredOutput:true,
      lifecycle:'current'
    });
    expect(Object.keys(bolt??{})).not.toContain('cost');
    expect(decoded.models.get('openrouter/deepseek/deepseek-v4')).toMatchObject({
      contextWindow:1000000,
      maxOutput:64000,
      inputModalities:['text','image','audio','video'],
      reasoningEfforts:['low','high','max']
    });
    expect(decoded.models.get('nvidia/nemotron-retired')?.lifecycle).toBe('deprecated');
  });

  it('does not guess a model alias across unrelated providers',()=>{
    const input={first:{id:'first',models:{shared:{id:'shared',limit:{context:1000}}}},second:{id:'second',models:{other:{id:'different',limit:{context:9000}}}}};
    const decoded=decodeModelsDevMetadata(input);
    expect(decoded.models.get('first/shared')?.contextWindow).toBe(1000);
    expect(decoded.models.get('second/other')?.contextWindow).toBe(9000);
    expect(decoded.models.has('second/shared')).toBe(false);
  });

  it('rejects malformed and empty catalog roots',()=>{
    expect(()=>decodeModelsDevMetadata(null)).toThrow('MODEL_METADATA_INVALID_ROOT');
    expect(()=>decodeModelsDevMetadata({nvidia:{id:'nvidia',models:{}}})).toThrow('MODEL_METADATA_EMPTY');
  });
});

describe('model metadata catalog refresh',()=>{
  it('uses a fixed public metadata URL, caches for 24 hours and never treats metadata as routing authority',async()=>{
    let time=1_000_000;
    const fetchImpl=vi.fn(async(url,init)=>new Response(JSON.stringify(fixture),{headers:{'content-type':'application/json'}}));
    const catalog=createModelMetadataCatalog({fetchImpl,now:()=>time});
    expect(catalog.status()).toMatchObject({state:'unavailable',modelCount:0,lastError:null});
    await catalog.refresh();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(MODEL_METADATA_SOURCE);
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({method:'GET',redirect:'error',cache:'no-store',headers:{Accept:'application/json'}});
    expect(catalog.status()).toMatchObject({state:'fresh',modelCount:3});
    expect(catalog.get('nvidia/nemotron-3.5-bolt-e4b')?.contextWindow).toBe(262144);
    expect(JSON.stringify(catalog.get('nvidia/nemotron-3.5-bolt-e4b'))).not.toContain('cost');
    time+=MODEL_METADATA_TTL_MS-1;
    await catalog.refresh();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent refreshes',async()=>{
    let resolveFetch:(value:Response)=>void=()=>{};
    const fetchImpl=vi.fn(()=>new Promise<Response>(resolve=>{resolveFetch=resolve;}));
    const catalog=createModelMetadataCatalog({fetchImpl});
    const first=catalog.refresh();
    const second=catalog.refresh();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    resolveFetch(new Response(JSON.stringify(fixture)));
    await Promise.all([first,second]);
    expect(catalog.status().state).toBe('fresh');
  });

  it('keeps the last good snapshot when the source is unavailable',async()=>{
    let time=2_000_000;
    let fail=false;
    const fetchImpl=vi.fn(async()=>fail?new Response('offline',{status:503}):new Response(JSON.stringify(fixture)));
    const catalog=createModelMetadataCatalog({fetchImpl,now:()=>time,retryMs:1000});
    await catalog.refresh();
    time+=MODEL_METADATA_TTL_MS+1;
    fail=true;
    const stale=await catalog.refresh();
    expect(stale).toMatchObject({state:'stale',modelCount:3,lastError:'MODEL_METADATA_HTTP_503'});
    expect(catalog.get('nvidia/nemotron-3.5-bolt-e4b')?.contextWindow).toBe(262144);
    await catalog.refresh();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('rejects oversized and invalid JSON responses without replacing a good snapshot',async()=>{
    let oversized=false;
    let time=2_000_000;
    const fetchImpl=vi.fn(async()=>oversized?new Response('x'.repeat(4096)):new Response(JSON.stringify(fixture)));
    const catalog=createModelMetadataCatalog({fetchImpl,maxBytes:2048,now:()=>time});
    await catalog.refresh();
    expect(catalog.status().state).toBe('fresh');
    time+=MODEL_METADATA_TTL_MS+1;
    oversized=true;
    const status=await catalog.refresh();
    expect(status).toMatchObject({state:'stale',lastError:'MODEL_METADATA_TOO_LARGE'});
    expect(catalog.get('nvidia/nemotron-3.5-bolt-e4b')?.contextWindow).toBe(262144);
  });

  it('propagates caller cancellation and does not store false freshness',async()=>{
    const controller=new AbortController();
    const catalog=createModelMetadataCatalog({fetchImpl:async(_url,{signal})=>{
      return await new Promise<Response>((_resolve,reject)=>signal?.addEventListener('abort',()=>reject(signal.reason),{once:true}));
    }});
    controller.abort();
    await expect(catalog.refresh(controller.signal)).rejects.toThrow();
    expect(catalog.status().state).toBe('unavailable');
  });
});
