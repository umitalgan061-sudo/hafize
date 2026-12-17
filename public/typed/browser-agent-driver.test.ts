import {describe,expect,it} from 'vitest';
import {MAX_AGENT_STEPS,pageForModel,runAgent,userChanges,type AgentDeps,type AgentState,type StepDecision,type StepRequest} from './browser-agent-driver.ts';
import type {SharedView,SharedElement} from './local-browser-client.ts';

function view(city='',filter='Tümü',over:Partial<SharedView>={}):SharedView{
  const elements:SharedElement[]=[
    {ref:'e0',role:'textbox',name:'Şehir',disabled:false,value:city},
    {ref:'e1',role:'combobox',name:'Filtre',disabled:false,value:filter,options:['Tümü','Otel','Müze']},
    {ref:'e2',role:'button',name:'Ara',disabled:false,submits:true}
  ];
  return {id:'s',url:'hafize-test:sehir-arama',seq:1,image:'x',controller:'agent',generation:1,approval:null,status:'observed',changed:false,revision:'a'.repeat(24),title:'Şehir arama',headings:['Gönderim bekliyor'],elements,sensitive:false,...over};
}
function harness(decisions:StepDecision[],opts:{approve?:boolean;stale?:boolean;start?:SharedView}={}){
  let page=opts.start??view();let stale=opts.stale??false;
  const requests:StepRequest[]=[];const acts:unknown[]=[];const states:string[]=[];let observes=0;
  const deps:AgentDeps={
    signal:new AbortController().signal,
    observe:async()=>{observes++;return page;},
    act:async a=>{
      acts.push(a);
      if(stale){stale=false;throw Object.assign(Error('stale'),{code:'BROWSER_STALE_DOCUMENT'});}
      if(a.kind==='type')page=view(a.text,page.elements[1]!.value,{status:'field_changed',changed:true});
      else if(a.kind==='select')page=view(page.elements[0]!.value,a.option,{status:'field_changed',changed:true});
      else if(a.kind==='submit')return {...page,status:'approval_required',approval:{id:'00000000-0000-4000-8000-000000000000',until:1,granted:false,target:{role:'button',name:'Ara',fields:[]}}};
      return page;
    },
    approve:async()=>opts.approve===false?null:(page={...page,status:'submitted',changed:true,headings:['Sonuçlar · '+page.elements[0]!.value+' · '+page.elements[1]!.value]}),
    decide:async r=>{requests.push(structuredClone(r));const d=decisions.shift();if(!d)throw Error('no decision');return {decision:d,modelMs:5,model:'m',step:r.step};},
    state:k=>states.push(k),log:()=>{}
  };
  return {deps,requests,acts,states,observes:()=>observes,page:()=>page};
}
const state=():AgentState=>({goal:'Canlı sekmede Ankara için otel ara',steps:0,history:[]});

describe('model-driven live tab',()=>{
  it('reads, types, selects, asks before sending, then reports what the page shows',async()=>{
    const h=harness([{kind:'type',ref:'e0',text:'Ankara',why:''},{kind:'select',ref:'e1',option:'Otel',why:''},{kind:'submit',ref:'e2',why:''},{kind:'done',message:'Sonuçlar · Ankara · Otel',why:''}]);
    const s=state();
    expect(await runAgent(s,h.deps)).toEqual({outcome:'done',message:'Sonuçlar · Ankara · Otel'});
    expect(h.acts).toEqual([{kind:'type',ref:'e0',text:'Ankara'},{kind:'select',ref:'e1',option:'Otel'},{kind:'submit',ref:'e2',approval:null}]);
    expect(h.requests[3]!.page.headings).toEqual(['Sonuçlar · Ankara · Otel']);
    expect(h.requests[3]!.history.at(-1)).toEqual({action:'submit Ara',result:'gönderildi'});
    expect(h.states).toContain('approval');
    expect(s.steps).toBe(4);
  });
  it('stops without sending when the owner says no',async()=>{
    const h=harness([{kind:'submit',ref:'e2',why:''}],{approve:false,start:view('Ankara','Otel')});
    expect((await runAgent(state(),h.deps)).outcome).toBe('denied');
    expect(h.page().status).not.toBe('submitted');
  });
  it('re-reads a page that moved under a step and lets the model decide again',async()=>{
    const h=harness([{kind:'type',ref:'e0',text:'Ankara',why:''},{kind:'done',message:'Bekliyor',why:''}],{stale:true});
    await runAgent(state(),h.deps);
    expect(h.observes()).toBe(2);
    expect(h.requests[1]!.history[0]!.result).toBe('sayfa değişmişti, yapılmadı');
  });
  it('never sends a private page to the model',async()=>{
    const h=harness([{kind:'done',message:'x',why:''}],{start:view('', 'Tümü',{sensitive:true})});
    expect((await runAgent(state(),h.deps)).outcome).toBe('private');
    expect(h.requests).toHaveLength(0);
    expect(()=>pageForModel(view('', 'Tümü',{elements:[{ref:'e0',role:'textbox',name:'Parola',disabled:false,sensitive:true}]}))).toThrow();
  });
  it('honours the step budget across rounds',async()=>{
    const h=harness([]);const s={...state(),steps:MAX_AGENT_STEPS};
    expect((await runAgent(s,h.deps)).outcome).toBe('limit');
    expect(h.requests).toHaveLength(0);
  });
  it('after a handoff, passes the owner’s edits and refuses to overwrite them',async()=>{
    const before=view('Ankara','Tümü'),after=view('Eskişehir','Otel');
    const changes=userChanges(before,after);
    expect(changes).toEqual([{name:'Şehir',from:'Ankara',to:'Eskişehir'},{name:'Filtre',from:'Tümü',to:'Otel'}]);
    const h=harness([{kind:'type',ref:'e0',text:'Ankara',why:''}],{start:after});
    expect(await runAgent(state(),h.deps,changes)).toMatchObject({outcome:'fail'});
    expect(h.acts).toHaveLength(0);
    expect(h.requests[0]!.changes).toEqual(changes);
  });
  it('lets a taken control abort the round',async()=>{
    const h=harness([{kind:'type',ref:'e0',text:'Ankara',why:''}]);
    h.deps.act=async()=>{throw Object.assign(Error('changed'),{code:'BROWSER_CONTROL_CHANGED'});};
    await expect(runAgent(state(),h.deps)).rejects.toMatchObject({code:'BROWSER_CONTROL_CHANGED'});
  });
});
