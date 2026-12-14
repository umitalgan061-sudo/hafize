import {describe,it,expect,vi} from 'vitest';
import {createNvidiaModelCatalog,isChatCandidate} from './nvidia-model-catalog.ts';
const ok=(ids:string[])=>Response.json({data:ids.map(id=>({id}))});
describe('NVIDIA model catalog cache',()=>{
 it('calls NVIDIA once per TTL, shares concurrent loads and passes a timeout signal',async()=>{
  let t=0;const fetchList=vi.fn(async(signal:AbortSignal)=>{expect(signal).toBeInstanceOf(AbortSignal);return ok(['a/chat','a/chat','b/chat']);});
  const c=createNvidiaModelCatalog({fetchList,now:()=>t});
  const [x,y]=await Promise.all([c.list(),c.list()]);
  expect(x).toEqual({models:['a/chat','b/chat'],source:'live'});expect(y.models).toEqual(['a/chat','b/chat']);
  t+=60*60_000;expect((await c.list()).source).toBe('cache');
  expect(fetchList).toHaveBeenCalledTimes(1);
  t+=6*60*60_000;expect((await c.list()).source).toBe('live');expect(fetchList).toHaveBeenCalledTimes(2);
 });
 it('serves the last good list when a refresh fails and waits before retrying',async()=>{
  let t=0,down=false;const fetchList=vi.fn(async()=>down?new Response('busy',{status:429}):ok(['m/one']));
  const c=createNvidiaModelCatalog({fetchList,now:()=>t,ttlMs:1000,retryMs:60_000});
  await c.list();down=true;t+=2000;
  expect(await c.list()).toEqual({models:['m/one'],source:'stale'});
  t+=1000;expect((await c.list()).source).toBe('stale');expect(fetchList).toHaveBeenCalledTimes(2);
  down=false;t+=60_000;expect((await c.list()).source).toBe('live');
  expect(c.status()).toMatchObject({cached:true,count:1,refreshFailures:1});
 });
 it('reports unavailable rather than inventing a list, including on a hung or invalid reply',async()=>{
  const hung=createNvidiaModelCatalog({timeoutMs:20,fetchList:(signal)=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)))});
  expect(await hung.list()).toEqual({models:[],source:'unavailable'});
  const bad=createNvidiaModelCatalog({fetchList:async()=>new Response('not json')});
  expect((await bad.list()).source).toBe('unavailable');
 });
 it('keeps chat models and drops retrieval and scoring models',()=>{
  for(const id of ['meta/llama-3.3-70b-instruct','nvidia/llama-3.1-nemotron-ultra-253b-v1','qwen/qwen3-coder-480b-a35b-instruct','deepseek-ai/deepseek-r1'])expect(isChatCandidate(id)).toBe(true);
  for(const id of ['nvidia/nemotron-3-embed-1b','nvidia/llama-3.2-nv-rerankqa-1b-v2','nvidia/nv-embedqa-e5-v5','snowflake/arctic-embed-l','nvidia/nemoretriever-parse','nvidia/llama-3.1-nemotron-70b-reward'])expect(isChatCandidate(id)).toBe(false);
 });
});

it('knows only chat models from a confirmed list, without fetching', async () => {
  let fetches = 0;
  const catalog = createNvidiaModelCatalog({ fetchList: async () => { fetches++; return Response.json({ data: [{ id: 'vendor/chat' }, { id: 'vendor/text-embed-1' }] }); } });
  expect(catalog.known('vendor/chat')).toBe(false);
  expect(fetches).toBe(0);
  await catalog.list();
  expect(catalog.known('vendor/chat')).toBe(true);
  expect(catalog.known('vendor/text-embed-1')).toBe(false);
  expect(catalog.known('vendor/other')).toBe(false);
  expect(fetches).toBe(1);
});
