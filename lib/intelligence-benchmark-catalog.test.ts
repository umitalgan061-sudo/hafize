// @vitest-environment node
import {existsSync,readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

// The benchmark catalog must point at evidence that exists, and must not carry scores of its own:
// numbers come only from running scripts/intelligence-benchmark.mjs.
const root=new URL('../',import.meta.url);
const catalog=JSON.parse(readFileSync(new URL('evals/benchmark/areas.json',root),'utf8'));
const AREAS=['turkish_understanding','reasoning','math','coding','debugging','technical_analysis','research','source_verification','task_planning','tool_selection','tool_use','memory_accuracy','multi_agent','vision','browser','automation','context_continuity','hallucination','task_completion'];

describe('Hafize Intelligence Benchmark catalog',()=>{
  it('lists each of the 19 measured abilities once',()=>{
    expect(catalog.areas.map((a:{id:string})=>a.id)).toEqual(AREAS);
  });
  it('points only at test files, scripts and eval suites that exist',()=>{
    for(const area of catalog.areas){
      for(const file of [...area.deterministic,...area.simulation])expect(existsSync(new URL(file,root)),area.id+' '+file).toBe(true);
      for(const suite of area.realModel)expect(existsSync(new URL('evals/suites/'+suite+'.json',root)),area.id+' '+suite).toBe(true);
    }
  });
  it('keeps the tiers apart and stores no score in the catalog',()=>{
    for(const area of catalog.areas){
      expect(Object.keys(area).sort()).toEqual(['acceptance','deterministic','id','name','realModel','simulation']);
      expect(JSON.stringify(area)).not.toMatch(/"(?:score|passRate|accuracy)"/);
    }
  });
});
