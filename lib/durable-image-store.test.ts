import {describe,it,expect,vi} from 'vitest';
import {createDurableImageStore,accountLimitBytes} from './durable-image-store.ts';
const env={UPSTASH_REDIS_REST_URL:'https://example.upstash.io',UPSTASH_REDIS_REST_TOKEN:'test-token'};
const recoveryKey=Buffer.alloc(32,3);
function fixture(){
 const values=new Map<string,string>(),indexes=new Map<string,Set<string>>();
 const fetchImpl=vi.fn(async(_url:unknown,init?:RequestInit)=>{
  const a=JSON.parse(String(init?.body));let result:unknown;
  if(a[0]==='SET'){values.set(a[1],a[2]);result='OK';}
  else if(a[0]==='GET')result=values.get(a[1])??null;
  else if(a[0]==='MGET')result=a.slice(1).map((k:string)=>values.get(k)??null);
  else if(a[0]==='ZREVRANGE')result=[...(indexes.get(a[1])??[])].reverse().slice(a[2],a[3]+1);
  else if(a[0]==='EVAL'){
   const keys=a.slice(3,3+a[2]),args=a.slice(3+a[2]),[meta,index,total,...parts]=keys;
   const set=indexes.get(index)??new Set<string>();indexes.set(index,set);
   if(a[1].includes('PERSIST')){
    if(parts.some((k:string)=>!values.has(k)))result=-1;
    else if(Number(values.get(total)||0)+args[3]>args[4]||(args[5]>0&&set.size>=args[5]))result=-2;
    else {values.set(meta,args[0]);set.add(args[2]);values.set(total,String(Number(values.get(total)||0)+args[3]));result=1;}
   }else if(values.get(meta)===args[0]){
    values.delete(meta);set.delete(args[1]);for(const k of parts)values.delete(k);
    values.set(total,String(Number(values.get(total)||0)-args[2]));result=1;
   }else result=0;
  }else throw Error('Unexpected Redis command');
  return Response.json({result});
 });
 const make=()=>createDurableImageStore({env,recoveryKey,fetchImpl:fetchImpl as typeof fetch});
 return {make,values,fetchImpl};
}
const image=(ownerId='alice',bytes=Buffer.from('private image bytes'))=>({ownerId,bytes,mime:'image/png',model:'test',prompt:'private prompt'});
describe('durable media',()=>{
 it('preserves images across process replacement and isolates owners',async()=>{
  const f=fixture(),s=f.make(),saved=await s.save(image());
  const fresh=f.make();
  expect((await fresh.read(saved.id,'alice'))?.bytes).toEqual(image().bytes);
  expect(await fresh.read(saved.id,'bob')).toBeNull();
  expect(await fresh.list('bob')).toEqual([]);
  expect(await fresh.list('alice')).toMatchObject([{id:saved.id,prompt:'private prompt'}]);
  expect(JSON.stringify(f.fetchImpl.mock.calls)).not.toContain('private prompt');
  expect(JSON.stringify([...f.values.values()])).not.toContain('private image bytes');
  expect(await fresh.remove(saved.id,'bob')).toBe(false);
  expect(await fresh.remove(saved.id,'alice')).toBe(true);
  expect(await s.read(saved.id,'alice')).toBeNull();
 });
 it('splits an 8 MiB image into bounded requests and reconstructs all bytes',async()=>{
  const f=fixture(),s=f.make(),bytes=Buffer.alloc(8*1024*1024,31),saved=await s.save(image('alice',bytes));
  expect(f.fetchImpl.mock.calls.filter(c=>JSON.parse(String(c[1]?.body))[0]==='SET')).toHaveLength(3);
  expect(f.fetchImpl.mock.calls.every(c=>Buffer.byteLength(String(c[1]?.body))<10*1024*1024)).toBe(true);
  expect((await s.read(saved.id,'alice'))?.bytes.equals(bytes)).toBe(true);
 });
 it('preserves a provider quota response as a distinct storage quota error',async()=>{
 const quota=createDurableImageStore({env,recoveryKey,kind:'document',fetchImpl:async()=>Response.json({error:'ERR max requests limit exceeded'},{status:400})});
 await expect(quota.save({ownerId:'alice',bytes:Buffer.from('small text'),mime:'text/plain',model:'document',prompt:'short.txt'})).rejects.toMatchObject({code:'IMAGE_STORAGE_QUOTA',status:507});
});

it('does not publish a partial upload when the provider fails',async()=>{
  const f=fixture();
  const broken=createDurableImageStore({env,recoveryKey,fetchImpl:async(url,init)=>{
   if(JSON.parse(String(init?.body))[0]==='EVAL')return new Response('',{status:503});
   return f.fetchImpl(url,init);
  }});
  await expect(broken.save(image())).rejects.toMatchObject({code:'IMAGE_STORAGE_UNAVAILABLE'});
  expect(await f.make().list('alice')).toEqual([]);
 });
 it('rejects corruption and invalid configuration',async()=>{
  const f=fixture(),s=f.make(),saved=await s.save(image());
  for(const k of f.values.keys())if(k.endsWith(':part:0'))f.values.set(k,'bad');
  await expect(s.read(saved.id,'alice')).rejects.toMatchObject({code:'IMAGE_STORAGE_CORRUPT'});
  const bad=createDurableImageStore({env:{...env,UPSTASH_REDIS_REST_URL:'https://evil.example'},recoveryKey});
  expect(bad.requested).toBe(true);expect(bad.configured).toBe(false);
  await expect(bad.save(image())).rejects.toMatchObject({code:'IMAGE_STORAGE_NOT_CONFIGURED'});
 });
});

it('keeps document and image namespaces separate across runtime replacement',async()=>{
 const f=fixture();const doc=()=>createDurableImageStore({env,recoveryKey,kind:'document',fetchImpl:f.fetchImpl as typeof fetch});
 const saved=await doc().save({ownerId:'alice',bytes:Buffer.from('Türkçe içerik'),mime:'text/plain',model:'document',prompt:'not.txt'});
 expect(saved.url).toMatch(new RegExp('^/api/documents/doc_[a-f0-9]{20}$'));
 expect((await doc().read(saved.id,'alice'))?.bytes.toString('utf8')).toBe('Türkçe içerik');
 expect(await doc().read(saved.id,'bob')).toBeNull();
 expect(await f.make().read(saved.id,'alice')).toBeNull();
 expect(await doc().list('alice')).toMatchObject([{id:saved.id,prompt:'not.txt',size:Buffer.byteLength('Türkçe içerik')}]);
 expect(await doc().remove(saved.id,'alice')).toBe(true);
 expect(await doc().read(saved.id,'alice')).toBeNull();
});

it('rejects new documents at the count cap without evicting existing ones',async()=>{
 const f=fixture(),s=createDurableImageStore({env,recoveryKey,kind:'document',fetchImpl:f.fetchImpl as typeof fetch});
 const input={ownerId:'alice',bytes:Buffer.from('x'),mime:'text/plain',model:'document',prompt:'not.txt'};
 const first=await s.save(input);
 for(let i=1;i<200;i++)await s.save(input);
 await expect(s.save(input)).rejects.toMatchObject({code:'IMAGE_STORAGE_CAPACITY'});
 expect(await s.list('alice',200)).toHaveLength(200);
 expect((await s.read(first.id,'alice'))?.bytes.toString()).toBe('x');
});

it('keeps one account well inside the free 256 MB Upstash database by default',()=>{
 const MB=1024*1024,stored=(raw:number)=>raw*4/3;
 expect(accountLimitBytes({},false)).toBe(48*MB);
 expect(accountLimitBytes({},true)).toBe(32*MB);
 expect(stored(accountLimitBytes({},false))+stored(accountLimitBytes({},true))).toBeLessThan(110*MB);
 expect(accountLimitBytes({HAFIZE_DURABLE_IMAGE_ACCOUNT_MB:'1000'},false)).toBe(96*MB);
 expect(accountLimitBytes({HAFIZE_DURABLE_DOCUMENT_ACCOUNT_MB:'2'},true)).toBe(16*MB);
 expect(accountLimitBytes({HAFIZE_DURABLE_IMAGE_ACCOUNT_MB:'abc'},false)).toBe(48*MB);
});

it('refuses a new image over the account cap and keeps what is already stored',async()=>{
 const f=fixture(),s=f.make();
 const kept=await s.save(image());
 f.values.set([...f.values.keys()].find(k=>k.endsWith('}:bytes'))!,String(48*1024*1024));
 await expect(s.save(image())).rejects.toMatchObject({code:'IMAGE_STORAGE_CAPACITY',status:507});
 expect((await s.read(kept.id,'alice'))?.bytes.toString()).toBe('private image bytes');
});


describe('two-account durable media partition',()=>{
 it('writes new records to Redis #2 and keeps legacy Redis #1 records readable and removable',async()=>{
  const primary=fixture(),secondary=fixture();
  const legacyStore=createDurableImageStore({env,recoveryKey,fetchImpl:primary.fetchImpl as typeof fetch});
  const legacy=await legacyStore.save(image('alice',Buffer.from('legacy primary record')));
  const dual=createDurableImageStore({
   env:{...env,UPSTASH_REDIS_REST_URL_2:'https://secondary.upstash.io',UPSTASH_REDIS_REST_TOKEN_2:'secondary-token'},
   recoveryKey,
   fetchImpl:primary.fetchImpl as typeof fetch,
   secondaryFetchImpl:secondary.fetchImpl as typeof fetch
  });
  const primaryCalls=primary.fetchImpl.mock.calls.length;
  const fresh=await dual.save(image('alice',Buffer.from('new secondary record')));
  expect(primary.fetchImpl.mock.calls).toHaveLength(primaryCalls);
  expect(secondary.fetchImpl).toHaveBeenCalled();
  expect((await dual.read(legacy.id,'alice'))?.bytes.toString()).toBe('legacy primary record');
  expect((await dual.read(fresh.id,'alice'))?.bytes.toString()).toBe('new secondary record');
  const listed=await dual.list('alice',20);
  expect(listed.map(row=>row.id)).toEqual(expect.arrayContaining([legacy.id,fresh.id]));
  expect(await dual.remove(legacy.id,'alice')).toBe(true);
  expect(await dual.remove(fresh.id,'alice')).toBe(true);
  expect(await dual.read(legacy.id,'alice')).toBeNull();
  expect(await dual.read(fresh.id,'alice')).toBeNull();
 });

 it('does not silently write to Redis #1 when configured Redis #2 rejects a new upload',async()=>{
  const primary=fixture();
  const failedSecondary=async()=>Response.json({error:'ERR max requests limit exceeded'},{status:400});
  const dual=createDurableImageStore({
   env:{...env,UPSTASH_REDIS_REST_URL_2:'https://secondary.upstash.io',UPSTASH_REDIS_REST_TOKEN_2:'secondary-token'},
   recoveryKey,fetchImpl:primary.fetchImpl as typeof fetch,secondaryFetchImpl:failedSecondary as typeof fetch
  });
  await expect(dual.save(image())).rejects.toMatchObject({code:'IMAGE_STORAGE_QUOTA',status:507});
  expect(primary.fetchImpl).not.toHaveBeenCalled();
 });
});
