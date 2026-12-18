import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHeadlessBrowser,findBrowser} from './headless-browser.ts';
import {runBrowserE2ECheck,e2eGoal,E2E_CITIES,E2E_FILTERS,E2E_KIND} from './browser-e2e-check.ts';

// CI has no model key, so a scripted policy answers in the model's tool-call
// format. The real-model run happens only from the owner's admin button.
const tool=(args:Record<string,unknown>)=>({id:'t',model:'betikli-politika',choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'c',type:'function',function:{name:'browser_step',arguments:JSON.stringify(args)}}]}}]});
const read=(payload:any)=>{const text=payload.messages[1].content as string;return {text,page:JSON.parse(text.slice(text.indexOf('```json\n')+8,text.lastIndexOf('\n```')))};};
function policy(wrongCity?:string){
 return async(payload:any)=>{
  const {text,page}=read(payload);
  const city=wrongCity??E2E_CITIES.find(c=>text.includes(c+' için'))!;
  const filter=E2E_FILTERS.find(f=>text.includes(' '+f.toLocaleLowerCase('tr-TR')+' ara'))!;
  const el=(n:string)=>page.elements.find((e:any)=>e.name===n);
  if(/submit Ara → gönderildi/.test(text))return tool({kind:'done',message:page.headings.join(' · '),why:'Sonuç görünüyor.'});
  if(el('Şehir').value!==city)return tool({kind:'type',ref:el('Şehir').ref,text:city,why:'Şehir alanı.'});
  if(el('Filtre').value!==filter)return tool({kind:'select',ref:el('Filtre').ref,option:filter,why:'Filtre.'});
  return tool({kind:'submit',ref:el('Ara').ref,why:'Alanlar hazır.'});
 };
}

describe('real-model + real-Chromium check',()=>{
 it('builds a goal from a random city and filter',()=>{
  expect(e2eGoal('İzmir','Müze')).toBe('İzmir için müze ara');
  expect(E2E_CITIES.length).toBeGreaterThanOrEqual(6);
 });
 it.skipIf(!findBrowser())('passes every check when the policy does the task, on actual Chromium',async()=>{
  const browser=createHeadlessBrowser({idleMs:5000});
  try{
   const picks=[3,1];
   const r=await runBrowserE2ECheck({browser,complete:policy(),signal:AbortSignal.timeout(60_000),pick:()=>picks.shift()!});
   expect(r.goal).toBe('Konya için müze ara');
   expect(r.kind).toBe(E2E_KIND);
   expect(r.checks.filter(c=>!c.ok)).toEqual([]);
   expect(r.ok).toBe(true);
   expect(r.steps.map(s=>s.kind)).toEqual(['type','select','submit','done']);
   expect(r.model).toBe('betikli-politika');
  }finally{browser.shutdown();}
 },90_000);
 it.skipIf(!findBrowser())('fails the field and heading checks when the policy types the wrong city',async()=>{
  const browser=createHeadlessBrowser({idleMs:5000});
  try{
   const picks=[0,0];
   const r=await runBrowserE2ECheck({browser,complete:policy('Bursa'),signal:AbortSignal.timeout(60_000),pick:()=>picks.shift()!});
   expect(r.goal).toBe('Ankara için otel ara');
   expect(r.ok).toBe(false);
   const failed=r.checks.filter(c=>!c.ok).map(c=>c.id).sort();
   expect(failed).toEqual(['fields','verified']);
  }finally{browser.shutdown();}
 },90_000);
 it('reports a model that never answers as a failed run, not a pass',async()=>{
  const opened:string[]=[];
  const browser={openPage:async()=>{opened.push('x');throw Object.assign(Error('BROWSER_UNAVAILABLE'),{code:'BROWSER_UNAVAILABLE'});}};
  await expect(runBrowserE2ECheck({browser:browser as any,complete:async()=>{throw Error('x');},signal:AbortSignal.timeout(5000)})).rejects.toThrow('BROWSER_UNAVAILABLE');
  expect(opened.length).toBe(1);
 });
 it('server route is owner-only, cooled down, uses the default model and keeps its own label',()=>{
  const src=readFileSync(new URL('../server.ts',import.meta.url),'utf8');
  const at=src.indexOf("'/api/models/status/browser-e2e'");
  expect(at).toBeGreaterThan(0);
  const route=src.slice(at,at+2200);
  expect(route).toMatch(/MODEL_LAB_OWNER_REQUIRED/);
  expect(route).toMatch(/BROWSER_E2E_COOLDOWN/);
  expect(route).toMatch(/1_800_000/);
  expect(route).toMatch(/NVIDIA_DEFAULT_MODEL/);
  expect(route).toMatch(/browserE2E/);
 });
});
