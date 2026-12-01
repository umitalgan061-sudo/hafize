import {expect, it} from 'vitest';
import {measureStream} from './provider-speed-benchmark.ts';

const frame = (delta: object, model = 'expected') => 'data: '+JSON.stringify({model,choices:[{delta}]})+'\n\n';
const response = (frames: string) => new Response(frames,{headers:{'Content-Type':'text/event-stream'}});
const measure = (frames: string) => measureStream(response(frames),performance.now(),'expected',s=>s==='Ankara.');
it('counts only visible content and requires terminal delivery',async()=>{
  const result=await measure(frame({reasoning_content:'hidden'})+frame({content:'Ankara.'})+'data: [DONE]\n\n');
  expect(result).toMatchObject({pass:true,chars:7,model:'expected'});
  expect(result.firstMs).toBeLessThanOrEqual(result.totalMs);
  await expect(measure(frame({content:'Ankara.'}))).rejects.toThrow('INCOMPLETE');
  await expect(measure(frame({reasoning_content:'Ankara.'})+'data: [DONE]\n\n')).rejects.toThrow('INCOMPLETE');
});
it('rejects substituted models and preserves wrong answers as completed measurements',async()=>{
  await expect(measure(frame({content:'Ankara.'},'other')+'data: [DONE]\n\n')).rejects.toThrow('MODEL_MISMATCH');
  expect((await measure(frame({content:'İzmir.'})+'data: [DONE]\n\n')).pass).toBe(false);
});
