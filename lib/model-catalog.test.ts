
import {describe,it,expect} from 'vitest';
import {classifyModel,catalogInventory} from './model-catalog.ts';
describe('model catalog inventory',()=>{
  it.each([
    ['nvidia/nemotron-3.5-embed-8b','embedding'],['nvidia/nemotron-3.5-rerank-8b','rerank'],
    ['nvidia/nemotron-3.5-parse','document'],['nvidia/nemotron-transcribe','asr'],
    ['nvidia/magpie-tts','tts'],['nvidia/riva-translate-4b','translation'],
    ['black-forest-labs/flux.2-klein-4b','image'],['nvidia/nemotron-3.5-super-vl-120b-a12b','vision'],
    ['nvidia/nemotron-3-ultra-550b-a55b','chat'],['moonshotai/kimi-k3.1-pro','chat'],
    ['qwen/qwen4-35b-a3b','chat,vision'],
    ['vendor/new-model','unknown']
  ])('classifies %s without assuming endpoint access',(id,kind)=>expect(classifyModel(id)).toEqual(kind==='chat,vision'?['chat','vision']:[kind]));
  it('adds exact context and capability metadata without turning metadata presence into access evidence',()=>{
    const id='nvidia/model-a';
    const metadata={id:'model-a',contextWindow:262144,maxOutput:32768,inputModalities:['text','image'],reasoning:true,reasoningEfforts:['low','high'],toolCall:true,structuredOutput:true,lifecycle:'current' as const};
    const rows=catalogInventory([id],[id],[],candidate=>candidate===id?metadata:undefined);
    expect(rows[0]).toMatchObject({id,listed:true,configured:true,evidence:'untested',cost:'unknown',metadata});
  });
  it('separates discovery, configuration, tested access and unknown pricing',()=>{
    const a='vendor/model-a',b='vendor/model-b';
    expect(catalogInventory([a],[b],[{model:b,status:'passed',chat:true}])).toEqual([
      {id:a,capabilities:['unknown'],listed:true,configured:false,evidence:'untested',cost:'unknown'},
      {id:b,capabilities:['unknown'],listed:false,configured:true,evidence:'chat_test_passed',cost:'unknown'}
    ]);
  });
});

it('classifies new multimodal and specialist families without treating them as interchangeable',()=>{expect(classifyModel('thinkingmachines/inkling-2-mini')).toEqual(['chat','vision']);expect(classifyModel('thinkingmachines/inkling-2-small')).toEqual(['chat','vision']);expect(classifyModel('perplexity-ai/pplx-decider-v1-3')).toEqual(['classification']);expect(classifyModel('fastino/gliner2-pii')).toEqual(['privacy']);});
