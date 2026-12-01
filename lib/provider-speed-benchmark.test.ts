import {expect, it} from 'vitest';
import {measureStream,isDirectProviderComparison,createQuickProviderComparison} from './provider-speed-benchmark.ts';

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


it('routes the reported Turkish benchmark request without capturing development or publishing',()=>{
  expect(isDirectProviderComparison('Nvidia mı daha hızlı groq mu test eder misin her şeyi')).toBe(true);
  expect(isDirectProviderComparison('NVIDIA ve Groq performans karşılaştırması')).toBe(true);
  expect(isDirectProviderComparison('NVIDIA ve Groq testlerini geliştir ve canlıya al')).toBe(false);
  expect(isDirectProviderComparison('NVIDIA test et')).toBe(false);
});
it('uses four fixed provider requests with verified models and enforces a cooldown',async()=>{
  let calls=0;
  const send:typeof fetch=async (url,init)=>{
    calls++;
    expect(['https://api.groq.com/openai/v1/chat/completions','https://integrate.api.nvidia.com/v1/chat/completions']).toContain(String(url));
    const p=JSON.parse(String(init?.body));
    const answer=p.messages[1].content.includes('JavaScript')?'[2,4]':'Ankara.';
    return response(frame({content:answer},p.model)+'data: [DONE]\n\n');
  };
  const run=createQuickProviderComparison({env:{GROQ_API_KEY:'test',NVIDIA_API_KEY:'test'},send,now:()=>1000});
  const models={text:'nvidia/text',voice:'nvidia/voice'};
  const report=await run(models,new AbortController().signal);
  expect(report).toContain('openai/gpt-oss-120b');
  expect(report).toContain('nvidia/voice');
  expect(report.match(/Doğru/g)).toHaveLength(4);
  expect(await run(models,new AbortController().signal)).toContain('Yeni test başlatılmadı');
  expect(calls).toBe(4);
});
it('reports missing keys without network access or manufactured latency',async()=>{
  const send:typeof fetch=async()=>{throw Error('unexpected network');};
  const run=createQuickProviderComparison({env:{},send});
  const report=await run({text:'nvidia/text',voice:'nvidia/voice'},new AbortController().signal);
  expect(report).toContain('GROQ_NOT_CONFIGURED');
  expect(report).toContain('NVIDIA_NOT_CONFIGURED');
});
