import assert from 'node:assert/strict';
import {okurFiles,okurPack,verifyOkurAsset} from '../public/typed/okur-pack.ts';
import {handleOkur} from '../public/typed/okur-worker.ts';
const base=okurPack.url.slice(0,okurPack.url.lastIndexOf('/')+1);
const assets=await Promise.all(okurFiles.map(async([path,size])=>{
  const res=await fetch(base+path,{signal:AbortSignal.timeout(60_000)});
  assert.ok(res.ok,path+' HTTP '+res.status);
  const data=await res.arrayBuffer();await verifyOkurAsset(path,size,data);return data;
}));
await handleOkur({id:1,type:'load',assets});
for(const [i,text] of ['Merhaba, ben Hafize.','Toplantı 3. katta, saat 09:30’da.'].entries()){
  const start=performance.now();
  const result=await handleOkur({id:i+2,type:'run',text,rate:1});
  assert.equal(result.sampleRate,48000);
  assert.ok(result.pcm.length>4800&&result.pcm.length<=48000*40);
  assert.ok(result.pcm.every(Number.isFinite));
  assert.ok(result.pcm.some(value=>Math.abs(value)>0.001));
  console.log('Okur 48 kHz: '+result.pcm.length+' samples, '+Math.round(performance.now()-start)+' ms CPU inference');
}
console.log('OKUR_REAL_INFERENCE_PASS');
