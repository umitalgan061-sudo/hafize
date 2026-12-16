/* @vitest-environment node */
import {describe,expect,it} from 'vitest';
import {mountWatchManager} from './proactive-watch-ui.ts';

// A minimal element tree: enough for the manager's own calls, no browser needed.
class FakeEl{
  tag:string;children:FakeEl[]=[];parent:FakeEl|null=null;className='';textContent='';value='';disabled=false;hidden=false;type='';rows=0;maxLength=0;isConnected=true;attrs:Record<string,string>={};listeners:Record<string,Array<()=>unknown>>={};
  constructor(tag:string){this.tag=tag;}
  setAttribute(k:string,v:string){this.attrs[k]=v;}
  append(...nodes:FakeEl[]){for(const n of nodes){n.parent=this;this.children.push(n);}}
  replaceChildren(){this.children=[];}
  querySelector(){return null;}
  addEventListener(t:string,f:()=>unknown){(this.listeners[t]??=[]).push(f);}
  async click(){for(const f of this.listeners.click??[])await f();}
  all():FakeEl[]{return [this,...this.children.flatMap(c=>c.all())];}
}
const doc={createElement:(tag:string)=>new FakeEl(tag),addEventListener:()=>{}} as unknown as Document;
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));

describe('watch manager controls',()=>{
  it('pauses, resumes and edits through the server and shows what the server stored',async()=>{
    let stored={id:'watch_1',condition:'Hizmet yeniden açıldığında resmi kaynak bunu duyurmalı.',urls:['https://example.com/status'],enabled:true,status:'active',createdAt:'2026-12-16T10:00:00.000Z',expiresAt:'2026-12-23T10:00:00.000Z',lastCheckedAt:null,checks:0,lastError:null};
    const requests:Array<{method:string;body:unknown}>=[];
    const api=(async(path:string,init?:RequestInit)=>{
      const method=init?.method??'GET';const body=init?.body?JSON.parse(String(init.body)):undefined;requests.push({method,body});
      if(method==='PATCH'){
        expect(path).toBe('/api/task-results/watches/watch_1');
        stored=body.paused===undefined?{...stored,...body,checks:0}:{...stored,enabled:!body.paused,status:body.paused?'paused':'active'};
        return Response.json({watch:stored});
      }
      return Response.json({watches:[stored],backend:'sqlite'});
    }) as typeof fetch;
    const host=new FakeEl('div');
    mountWatchManager(host as unknown as HTMLElement,doc,api);await flush();
    const find=(label:string)=>host.all().find(el=>el.tag==='button'&&el.textContent===label);
    expect(host.all().some(el=>el.textContent.startsWith('Etkin'))).toBe(true);
    await find('Takibi duraklat')!.click();await flush();
    expect(requests.find(r=>r.method==='PATCH')?.body).toEqual({paused:true});
    expect(host.all().some(el=>el.textContent.startsWith('Duraklatıldı'))).toBe(true);
    await find('Takibi sürdür')!.click();await flush();
    expect(host.all().some(el=>el.textContent.startsWith('Etkin'))).toBe(true);
    const areas=host.all().filter(el=>el.tag==='textarea');
    areas[0]!.value='Hizmet bakım sonrası açıldığında durum sayfası bunu göstermeli.';
    await find('Değişikliği kaydet')!.click();await flush();
    expect(requests.at(-2)).toEqual({method:'PATCH',body:{condition:'Hizmet bakım sonrası açıldığında durum sayfası bunu göstermeli.',urls:['https://example.com/status']}});
    expect(host.all().some(el=>el.tag==='strong'&&el.textContent==='Hizmet bakım sonrası açıldığında durum sayfası bunu göstermeli.')).toBe(true);
  });
});
