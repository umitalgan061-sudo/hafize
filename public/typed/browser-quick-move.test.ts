import {describe,expect,it} from 'vitest';
import {quickMove,runAgent,type AgentAction,type AgentDeps,type StepRequest} from './browser-agent-driver.ts';
import {parseBrowserPanelCommand} from './browser-panel-command.ts';
import type {SharedView} from './local-browser-client.ts';

const two=[{title:'A',url:'https://a.example/',active:true},{title:'B',url:'https://b.example/',active:false}];
const three=[{title:'A',url:'https://a.example/',active:false},{title:'B',url:'https://b.example/',active:true},{title:'C',url:'https://c.example/',active:false}];
function page(over:Partial<SharedView>={}):SharedView{
  return {id:'s',url:'https://a.example/',seq:1,image:'x',controller:'agent',generation:1,approval:null,status:'observed',changed:false,revision:'a'.repeat(24),title:'A',headings:[],elements:[],sensitive:false,tabs:two,...over} as SharedView;
}
function harness(start:SharedView,after:(a:AgentAction)=>SharedView|Error){
  const acts:AgentAction[]=[];const asked:StepRequest[]=[];
  const deps:AgentDeps={signal:new AbortController().signal,observe:async()=>start,
    act:async a=>{acts.push(a);const r=after(a);if(r instanceof Error)throw r;return r;},
    approve:async()=>null,decide:async r=>{asked.push(r);return {decision:{kind:'done',message:'model',why:''},modelMs:5,model:'m',step:r.step};},
    state:()=>{},log:()=>{}};
  return {deps,acts,asked};
}

describe('short browser moves without a model call',()=>{
  it('recognises spoken scroll and tab commands',()=>{
    expect(quickMove('Biraz aşağı kaydır.',page())).toEqual({kind:'scroll',direction:'down',why:'kullanıcının kısa komutu'});
    expect(quickMove('Hafize, yukarı kaydır',page())).toEqual({kind:'scroll',direction:'up',why:'kullanıcının kısa komutu'});
    expect(quickMove('sayfayı aşağıya kaydır',page())?.kind).toBe('scroll');
    expect(quickMove('Diğer sekmeye geç.',page())).toEqual({kind:'tab',index:1,why:'kullanıcının kısa komutu'});
    expect(quickMove('sonraki sekmeye geç',page({tabs:three}))).toEqual({kind:'tab',index:2,why:'kullanıcının kısa komutu'});
    expect(quickMove('önceki sekmeye geç',page({tabs:three}))).toEqual({kind:'tab',index:0,why:'kullanıcının kısa komutu'});
    expect(quickMove('üçüncü sekmeye geç',page({tabs:three}))).toEqual({kind:'tab',index:2,why:'kullanıcının kısa komutu'});
    expect(quickMove('Önceki sekmeye dön.',page({tabs:three}))).toEqual({kind:'tab',index:0,why:'kullanıcının kısa komutu'});
    expect(quickMove('ilk sekmeye geri dön',page({tabs:three}))).toEqual({kind:'tab',index:0,why:'kullanıcının kısa komutu'});
  });
  it('leaves anything unclear to the model',()=>{
    expect(quickMove('diğer sekmeye geç',page({tabs:three}))).toBeNull();
    expect(quickMove('ikinci sekmeye geç',page({tabs:three}))).toBeNull();
    expect(quickMove('üçüncü sekmeye geç',page())).toBeNull();
    expect(quickMove('yukarı in',page())).toBeNull();
    expect(quickMove('aşağı kaydır ve fiyatları oku',page())).toBeNull();
    expect(quickMove('bu sayfayı bana anlat',page())).toBeNull();
    expect(quickMove('diğer sekmeye geç',page({tabs:undefined}))).toBeNull();
  });
  it('scrolls on the public-web tab and answers without asking the model',async()=>{
    const h=harness(page(),()=>page({status:'scrolled',changed:true}));
    expect(await runAgent({goal:'biraz aşağı kaydır',steps:0,history:[],web:true},h.deps)).toEqual({outcome:'done',message:'Aşağı kaydırdım.'});
    expect(h.acts).toEqual([{kind:'scroll',direction:'down'}]);
    expect(h.asked).toHaveLength(0);
  });
  it('says so when the page is already at the end',async()=>{
    const h=harness(page(),()=>page({status:'scrolled',changed:false}));
    expect((await runAgent({goal:'aşağı kaydır',steps:0,history:[],web:true},h.deps)).message).toBe('Sayfa daha aşağı inmiyor; sonundayız.');
  });
  it('switches tabs and names the page',async()=>{
    const h=harness(page(),()=>page({status:'tab_switched',title:'B',url:'https://b.example/',tabs:[{...two[0]!,active:false},{...two[1]!,active:true}]}));
    expect(await runAgent({goal:'diğer sekmeye geç',steps:0,history:[],web:true},h.deps)).toEqual({outcome:'done',message:'2. sekmeye geçtim: B'});
    expect(h.acts).toEqual([{kind:'tab',index:1}]);
  });
  it('hands a refused move to the model instead of failing',async()=>{
    const h=harness(page(),()=>Object.assign(Error('gone'),{code:'BROWSER_STALE_DOCUMENT'}));
    expect((await runAgent({goal:'diğer sekmeye geç',steps:0,history:[],web:true},h.deps)).message).toBe('model');
    expect(h.asked).toHaveLength(1);
  });
  it('does not take the short path off the public web, after a handoff or mid-task',async()=>{
    for(const [s,changes] of [[{goal:'aşağı kaydır',steps:0,history:[]},[]],[{goal:'aşağı kaydır',steps:0,history:[],web:true},[{name:'Not',from:'',to:'x'}]],[{goal:'aşağı kaydır',steps:2,history:[],web:true},[]]] as const){
      const h=harness(page(),()=>page());
      await runAgent({...s,history:[]},h.deps,[...changes]);
      expect(h.acts).toEqual([]);expect(h.asked).toHaveLength(1);
    }
  });
  it('accepts spoken punctuation and the wake word in panel commands',()=>{
    expect(parseBrowserPanelCommand('Tarayıcıyı kapat.')).toEqual({kind:'closePanel'});
    expect(parseBrowserPanelCommand('Hafize, tarayıcıyı kapat.')).toEqual({kind:'closePanel'});
    expect(parseBrowserPanelCommand('Hafize, sekmeleri listele')).toEqual({kind:'list'});
    expect(parseBrowserPanelCommand('Tarayıcıyı kapat?')).toEqual({kind:'closePanel'});
  });
});
