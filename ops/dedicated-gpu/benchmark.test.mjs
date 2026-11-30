import {describe,it,expect} from 'vitest';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {measure,MODEL,CASES} from './benchmark.mjs';
const event=o=>'data: '+JSON.stringify(o)+'\n\n';
function stream(model=MODEL,done=true,content='Merhaba'){return new Response(event({model,choices:[{delta:{reasoning_content:'wait'}}]})+event({model,choices:[{delta:{content}}]})+event({model,usage:{completion_tokens:1}})+(done?'data: [DONE]\n\n':''),{headers:{'content-type':'text/event-stream'}});}
describe('dedicated benchmark',()=>{
 it('requires visible text, correct identity and finished stream',async()=>{const r=await measure('https://test.hf.space/v1','x',CASES[0],async()=>stream());expect(r.passed).toBe(true);expect(r.tokens).toBe(1);expect(r.firstMs).toBeGreaterThanOrEqual(0);});
 it('rejects model substitution',async()=>{await expect(measure('https://test.hf.space/v1','x',CASES[0],async()=>stream('other'))).rejects.toThrow('MODEL_MISMATCH');});
 it('rejects partial or empty replies',async()=>{for(const s of [stream(MODEL,false),stream(MODEL,true,'')])await expect(measure('https://test.hf.space/v1','x',CASES[0],async()=>s)).rejects.toThrow('INCOMPLETE');});
 it('reports wrong answers without inventing a quality score',async()=>{expect((await measure('https://test.hf.space/v1','x',CASES[0],async()=>stream(MODEL,true,'wrong'))).passed).toBe(false);});
});

it('startup shell parses on the deployment platform',()=>{if(process.platform==='win32')return;const result=spawnSync('sh',['-n',fileURLToPath(new URL('./start.sh',import.meta.url))],{encoding:'utf8'});expect(result.error).toBeUndefined();expect(result.status,result.stderr).toBe(0);});
