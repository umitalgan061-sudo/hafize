
import {describe,it,expect,vi} from 'vitest';
import {modelLabAction} from './model-lab-http.ts';
import {createModelLab} from './model-lab.ts';
describe('model lab HTTP actions',()=>{
  it('never passes arbitrary paths, models, questions, or provider overrides to upstream',async()=>{
    const request=vi.fn(async()=>new Response(JSON.stringify({data:[]})));
    const lab=createModelLab({allowed:['nvidia/example'],request});
    for(const body of [{action:'council',question:'x'},{action:'discover',url:'https://example.com'},{action:'probe',model:'https://example.com'},{action:'probe',model:'vendor/unknown'},{action:'batch',model:'nvidia/example'},null])await expect(modelLabAction(lab,body)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    expect((await modelLabAction(lab,{action:'discover'})).catalog?.ids).toEqual([]);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

it('returns actual comprehensive round evidence and refuses provider overrides',async()=>{
 const request=vi.fn(async(_path,body)=>new Response(JSON.stringify({choices:[{message:body?.tools?{tool_calls:[{function:{name:'benchmark_echo',arguments:'{"value":42}'}}]}:{content:'{"capital":"Ankara","math":383,"code":12}'}}]})));
 const lab=createModelLab({allowed:['nvidia/example'],request});
 await expect(modelLabAction(lab,{action:'comprehensive',apiKey:'not-accepted'})).rejects.toThrow();
 expect(request).not.toHaveBeenCalled();
 const result=await modelLabAction(lab,{action:'comprehensive'});
 expect(result).toMatchObject({comprehensive:{smoke:[{model:'nvidia/example',status:'passed'}],pending:[]}});
 expect(request.mock.calls.length).toBeLessThanOrEqual(5);
});

it('translates only explicitly submitted text through the fixed Riva model without retaining it',async()=>{let snapshot:unknown;const request=vi.fn(async(_path,body)=>{expect(body.model).toBe('nvidia/riva-translate-4b-instruct-v2');expect(body.messages[0].content).toBe('en-tr');return new Response(JSON.stringify({choices:[{message:{content:'Merhaba'}}]}));});const lab=createModelLab({allowed:[],request,storage:{load:()=>null,save:value=>{snapshot=value;}}});await expect(modelLabAction(lab,{action:'translate_text',text:'Hello test',pair:'en-tr'})).rejects.toThrow();await expect(modelLabAction(lab,{action:'translate_text',text:'Hello test',pair:'en-tr',consent:true,url:'https://example.com'})).rejects.toThrow();expect(request).not.toHaveBeenCalled();expect(await modelLabAction(lab,{action:'translate_text',text:'Hello test',pair:'en-tr',consent:true})).toMatchObject({translationOutput:{text:'Merhaba',pair:'en-tr'}});expect(JSON.stringify(snapshot)).not.toContain('Hello test');expect(JSON.stringify(snapshot)).not.toContain('Merhaba');expect(request).toHaveBeenCalledTimes(1);});

it('performs consented semantic retrieval with separate passage and query calls and no stored text',async()=>{const model='nvidia/nemotron-3.5-embed-1b';let snapshot:unknown;const request=vi.fn(async(_path,body)=>{expect(body.model).toBe(model);expect(body.modality).toBe('text');return new Response(JSON.stringify({data:(body.input_type==='passage'?[[0,1],[1,0]]:[[1,0]]).map((embedding,index)=>({index,embedding}))}));});const lab=createModelLab({allowed:[],specialistModels:[model],request,storage:{load:()=>null,save:value=>{snapshot=value;}}});const input={action:'semantic_search',text:'Elma.\n\nAnkara başkent.',query:'Türkiye merkezi',model,consent:true};await expect(modelLabAction(lab,{...input,consent:false})).rejects.toThrow();await expect(modelLabAction(lab,{...input,model:'vendor/unknown'})).rejects.toThrow();expect(request).not.toHaveBeenCalled();expect(await modelLabAction(lab,input)).toMatchObject({semanticOutput:{model,results:[{source:2,text:'Ankara başkent.'},{source:1}]}});expect(request).toHaveBeenCalledTimes(2);expect(request.mock.calls.map(c=>c[1].input_type)).toEqual(['passage','query']);expect(JSON.stringify(snapshot)).not.toContain('Ankara başkent');});

it('uses the hosted rerank contract, shares lab request budget and validates every ranked source',async()=>{
 let snapshot:unknown;let invalid=false;
 const request=vi.fn(async(path,body)=>{expect(path).toBe('/reranking');expect(body.model).toBe('nvidia/nemotron-3.5-rerank-8b');expect(body.query.text).toBeTruthy();return Response.json({rankings:invalid?[{index:0,logit:1},{index:0,logit:2}]:body.passages.map((_p:unknown,index:number)=>({index,logit:index===1?9:1}))});});
 const lab=createModelLab({allowed:[],rerankConfigured:true,request,storage:{load:()=>null,save:value=>{snapshot=value;}}});
 const input={action:'rerank_text',text:'Elma.\n\nAnkara başkent.',query:'Türkiye merkezi',consent:true};
 await expect(modelLabAction(lab,{...input,consent:false})).rejects.toThrow();
 expect(request).not.toHaveBeenCalled();
 await expect(modelLabAction(lab,{action:'rerank_probe'})).resolves.toMatchObject({reranking:{status:'passed',relevantFirst:true}});
 await expect(modelLabAction(lab,input)).resolves.toMatchObject({rerankOutput:{results:[{source:2,text:'Ankara başkent.',logit:9},{source:1}]}});
 expect(JSON.stringify(snapshot)).not.toContain('Ankara başkent');expect(lab.status().requestsRemaining).toBe(10);
 invalid=true;await expect(modelLabAction(lab,input)).rejects.toThrow('MODEL_LAB_INVALID_RERANK_RESPONSE');
});


describe('Perplexity Decider synthetic diagnostic',()=>{
  const output=(positive:unknown,negative:unknown,model='pplx-decider-v1.3')=>({model,answers:{positive:{type:'noul',noul:positive},negative:{type:'noul',noul:negative}},usage:{input_tokens:30,output_tokens:2}});
  it('uses one fixed request, validates both opposite answers, and reuses fresh evidence',async()=>{
    let snapshot:unknown;
    const request=vi.fn(async(path,body)=>{expect(path).toBe('/decisions');expect(body.model).toBe('perplexity-ai/pplx-decider-v1.3');expect(Object.keys(body.questions)).toEqual(['positive','negative']);return Response.json(output(.98,.02));});
    const lab=createModelLab({allowed:[],request,storage:{load:()=>null,save:v=>{snapshot=v;}}});
    for(const raw of [{action:'decider_probe',state:'private input'},{action:'decider_probe',questions:{}},{action:'decider_probe',model:'other/model'},{action:'decider_probe',url:'https://example.com'}])await expect(modelLabAction(lab,raw)).rejects.toThrow('MODEL_LAB_INVALID_ACTION');
    expect(request).not.toHaveBeenCalled();
    expect(await modelLabAction(lab,{action:'decider_probe'})).toMatchObject({decision:{status:'passed',mode:'synthetic_decision',positive:.98,negative:.02}});
    expect(lab.status().requestsRemaining).toBe(11);
    expect(await lab.deciderProbe()).toMatchObject({status:'passed'});
    expect(request).toHaveBeenCalledTimes(1);
    const restored=createModelLab({allowed:[],request,storage:{load:()=>snapshot,save:()=>{}}});
    expect(await restored.deciderProbe()).toMatchObject({status:'passed',positive:.98,negative:.02});
    expect(request).toHaveBeenCalledTimes(1);
  });
  it.each([output(.5,.5),output(.98,.98),output('0.98',.02),output(1.5,.02),output(.98,.02,'different-model'),{answers:{positive:{type:'noul',noul:1}}}])('does not mark weak or malformed evidence passed',async data=>{
    const lab=createModelLab({allowed:[],request:async()=>Response.json(data)});
    expect(await lab.deciderProbe()).toMatchObject({status:'invalid_response'});
  });
  it('distinguishes access rejection from quota and respects the common provider pause',async()=>{
    const denied=createModelLab({allowed:[],request:async()=>new Response('',{status:403})});
    expect(await denied.deciderProbe()).toMatchObject({status:'auth_rejected',positive:null,negative:null});
    const request=vi.fn(async()=>new Response('',{status:429}));
    const limited=createModelLab({allowed:[],request});
    expect(await limited.deciderProbe()).toMatchObject({status:'rate_limited'});
    await expect(limited.discover()).rejects.toThrow('MODEL_LAB_PROVIDER_PAUSED');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('requires current explicit NVIDIA test intent at the existing agent boundary',async()=>{
    const {createNvidiaAgentWorkspace}=await import('./nvidia-agent-workspace.ts');
    const request=vi.fn(async()=>Response.json(output(.98,.02)));
    const lab=createModelLab({allowed:[],request});
    for(const ownerRequest of ['Merhaba','NVIDIA test etme','NVIDIA hakkında bilgi ver']){
      const workspace=createNvidiaAgentWorkspace({lab,ownerRequest,nimStatus:()=>null});
      await expect(workspace.execute({action:'decider_probe'})).rejects.toThrow('NVIDIA_WORKSPACE_TEST_NOT_AUTHORIZED');
    }
    expect(request).not.toHaveBeenCalled();
    const workspace=createNvidiaAgentWorkspace({lab,ownerRequest:'NVIDIA Decider test et',nimStatus:()=>null});
    await expect(workspace.execute({action:'decider_probe',state:'private text'})).rejects.toThrow('NVIDIA_WORKSPACE_INVALID_INPUT');
    expect(request).not.toHaveBeenCalled();
    expect(await workspace.execute({action:'decider_probe'})).toMatchObject({status:'passed'});
    expect(request).toHaveBeenCalledTimes(1);
  });
});


describe('GLiNER2 synthetic privacy diagnostic',()=>{
 const model='fastino/gliner2-pii';
 const output=(text:string,missing=false,wrong=false)=>{const span=(value:string)=>({text:value,start:text.indexOf(value)+(wrong?1:0),end:text.indexOf(value)+value.length,confidence:.95});return{model,choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({entities:{email:[span('jane@example.com')],phone_number:missing?[]:[span('+1 202-555-0142')]}})}}]};};
 it('runs only a fixed synthetic input, records counts, caches evidence and excludes PII from general chat candidates',async()=>{let snapshot:unknown;const request=vi.fn(async(path,body)=>{expect(path).toBe('/chat/completions');expect(body).toMatchObject({model,stream:false,labels:['email','phone_number'],flat_ner:true});expect(body.messages).toHaveLength(1);return Response.json(output(body.messages[0].content));});const lab=createModelLab({allowed:[model],request,storage:{load:()=>null,save:v=>{snapshot=v;}}});expect(lab.status().eligible).not.toContain(model);for(const body of [{action:'gliner2_probe',text:'private'},{action:'gliner2_probe',model},{action:'gliner2_probe',labels:['password']},{action:'gliner2_probe',url:'https://example.com'}])await expect(modelLabAction(lab,body)).rejects.toThrow('MODEL_LAB_INVALID_ACTION');expect(request).not.toHaveBeenCalled();expect(await modelLabAction(lab,{action:'gliner2_probe'})).toMatchObject({pii:{status:'passed',mode:'synthetic_pii',matches:2,unexpected:0}});expect(lab.status().requestsRemaining).toBe(11);expect(lab.status().publicInventory.find(r=>r.apiId===model)).toMatchObject({configured:true,evidence:'passed'});expect(JSON.stringify(snapshot)).not.toContain('jane@example.com');expect(JSON.stringify(snapshot)).not.toContain('202-555-0142');expect(await lab.gliner2Probe()).toMatchObject({status:'passed'});const restored=createModelLab({allowed:[],request,storage:{load:()=>snapshot,save:()=>{}}});expect(await restored.gliner2Probe()).toMatchObject({status:'passed'});expect(request).toHaveBeenCalledTimes(1);});
 it.each([true,false])('rejects missed or invalid spans (missing=%s)',async missing=>{const lab=createModelLab({allowed:[],request:async(_path,body)=>Response.json(output(String((body?.messages as {content:string}[])[0]!.content),missing,!missing))});expect(await lab.gliner2Probe()).toMatchObject({status:'invalid_response'});});
 it('preserves common quota pause and requires current explicit NVIDIA test consent',async()=>{const {createNvidiaAgentWorkspace}=await import('./nvidia-agent-workspace.ts');const request=vi.fn(async()=>new Response('',{status:429}));const lab=createModelLab({allowed:[],request});const denied=createNvidiaAgentWorkspace({lab,ownerRequest:'NVIDIA test etme',nimStatus:()=>null});await expect(denied.execute({action:'gliner2_probe'})).rejects.toThrow('NVIDIA_WORKSPACE_TEST_NOT_AUTHORIZED');const permitted=createNvidiaAgentWorkspace({lab,ownerRequest:'NVIDIA GLiNER2 test et',nimStatus:()=>null});await expect(permitted.execute({action:'gliner2_probe',text:'private'})).rejects.toThrow('NVIDIA_WORKSPACE_INVALID_INPUT');expect(request).not.toHaveBeenCalled();expect(await permitted.execute({action:'gliner2_probe'})).toMatchObject({status:'rate_limited',matches:null});await expect(lab.discover()).rejects.toThrow('MODEL_LAB_PROVIDER_PAUSED');expect(request).toHaveBeenCalledTimes(1);});
});
