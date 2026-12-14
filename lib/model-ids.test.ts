import {describe,expect,it} from 'vitest';
import {readFileSync,readdirSync} from 'node:fs';
import {SHARED_MODEL_IDS} from './model-ids.ts';

// Finding 28: shared model ids live in one place. Only the id module and the public NVIDIA
// inventory (a data table of what NVIDIA lists) may spell them out; tests may too.
const ALLOWED=new Set(['model-ids.ts','nvidia-public-inventory.ts']);
const sources=[{name:'server.ts',text:readFileSync(new URL('../server.ts',import.meta.url),'utf8')},
 ...readdirSync(new URL('.',import.meta.url)).filter(f=>f.endsWith('.ts')&&!f.endsWith('.test.ts')&&!ALLOWED.has(f))
  .map(f=>({name:`lib/${f}`,text:readFileSync(new URL(f,import.meta.url),'utf8')}))];

describe('shared model ids',()=>{
 it('keeps the exact ids the routes depended on',()=>{
  expect(SHARED_MODEL_IDS.GPT_OSS_120B).toBe('openai/gpt-oss-120b');
  expect(SHARED_MODEL_IDS.QWEN_GROQ_27B).toBe('qwen/qwen3.8-27b');
  expect(SHARED_MODEL_IDS.MISTRAL_LARGE_4).toBe('mistralai/mistral-large-4-1t-a52b');
  expect(new Set(Object.values(SHARED_MODEL_IDS)).size).toBe(Object.keys(SHARED_MODEL_IDS).length);
 });
 it('is the only place outside data tables that spells a shared id',()=>{
  const offenders:string[]=[];
  for(const {name,text} of sources)for(const id of Object.values(SHARED_MODEL_IDS))if(text.includes(id))offenders.push(`${name}: ${id}`);
  expect(offenders).toEqual([]);
 });
});
