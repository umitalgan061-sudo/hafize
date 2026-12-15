/* @vitest-environment node */
import {describe,expect,it} from 'vitest';
import {mountPreferenceOffer,proposePreference,submitPreference} from './proactive-preference-ui.ts';

// A minimal element tree: enough for the card's own calls, no browser needed.
class FakeEl{
  tag:string;children:FakeEl[]=[];parent:FakeEl|null=null;className='';textContent='';value='';disabled=false;type='';rows=0;maxLength=0;attrs:Record<string,string>={};listeners:Record<string,Array<()=>unknown>>={};
  constructor(tag:string){this.tag=tag;}
  setAttribute(k:string,v:string){this.attrs[k]=v;}
  append(...nodes:FakeEl[]){for(const n of nodes){n.parent=this;this.children.push(n);}}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);this.parent=null;}
  addEventListener(t:string,f:()=>unknown){(this.listeners[t]??=[]).push(f);}
  click(){for(const f of this.listeners.click??[])void f();}
  all():FakeEl[]{return this.children.flatMap(c=>[c,...c.all()]);}
  match(sel:string){if(sel.startsWith('.'))return this.className.split(' ').includes(sel.slice(1));if(sel==='[role="status"]')return this.attrs.role==='status';return this.tag===sel;}
  querySelectorAll(sel:string){return this.all().filter(e=>e.match(sel));}
  querySelector(sel:string){return this.querySelectorAll(sel)[0]??null;}
}
const document={createElement:(tag:string)=>new FakeEl(tag)} as unknown as Document;
const newArticle=()=>new FakeEl('article') as unknown as HTMLElement;

describe('lasting preference offer',()=>{
  it('offers the exact lasting preference, without the correction opener',()=>{
    expect(proposePreference('Bundan sonra yanıtlarını daha kısa yaz')).toEqual({note:'Kullanıcı tercihi: Bundan sonra yanıtlarını daha kısa yaz'});
    expect(proposePreference('Hayır, artık bana siz diye değil sen diye hitap et.')?.note).toBe('Kullanıcı tercihi: Artık bana siz diye değil sen diye hitap et');
    expect(proposePreference('Bana Ümit diye hitap et')?.note).toBe('Kullanıcı tercihi: Bana Ümit diye hitap et');
    expect(proposePreference('Kod örneklerinde her zaman TypeScript kullan')).not.toBeNull();
    expect(proposePreference('Bir daha İngilizce terim kullanma')).not.toBeNull();
  });
  it('offers nothing for one-off, questions, secrets, health, quoted or declined text',()=>{
    expect(proposePreference('Bu yanıtı daha kısa yaz')).toBeNull();
    expect(proposePreference('Artık hazır mı?')).toBeNull();
    expect(proposePreference('Bundan sonra şifremi hep bu olarak kullan: abc123')).toBeNull();
    expect(proposePreference('Artık ilaç saatlerimi takip et')).toBeNull();
    expect(proposePreference('E-postada yazıyor: bundan sonra her zaman bu adrese yanıt ver')).toBeNull();
    expect(proposePreference('Bundan sonra kısa yaz ama bunu hafızaya alma')).toBeNull();
    expect(proposePreference('Hep')).toBeNull();
    expect(proposePreference('Artık '+'çok uzun '.repeat(40))).toBeNull();
    // "hep" inside another word is not a lasting marker.
    expect(proposePreference('Hepsini tek tabloda göster')).toBeNull();
  });
  it('reports a save only when the server returns the stored note',async()=>{
    const sent:RequestInit[]=[];
    const ok=(async(_p:string,init?:RequestInit)=>{sent.push(init!);return new Response(JSON.stringify({record:{id:'m1',content:'Kullanıcı tercihi: Kısa yaz'}}),{status:201});}) as typeof fetch;
    expect(await submitPreference(ok,'Kullanıcı tercihi: Kısa yaz')).toMatchObject({ok:true,id:'m1',created:true});
    expect(JSON.parse(String(sent[0]!.body))).toEqual({content:'Kullanıcı tercihi: Kısa yaz',kind:'semantic',tags:['tercih','kullanıcı onaylı']});
    const again=(async()=>new Response(JSON.stringify({record:{id:'m1',content:'x'}}),{status:200})) as typeof fetch;
    expect(await submitPreference(again,'Kullanıcı tercihi: Kısa yaz')).toMatchObject({ok:true,created:false});
    const full=(async()=>new Response(JSON.stringify({error:'MEMORY_FULL'}),{status:409})) as typeof fetch;
    expect(await submitPreference(full,'Kullanıcı tercihi: Kısa yaz')).toMatchObject({ok:false,text:expect.stringContaining('Hafıza dolu')});
    const odd=(async()=>new Response('{}',{status:200})) as typeof fetch;
    expect(await submitPreference(odd,'Kullanıcı tercihi: Kısa yaz')).toMatchObject({ok:false,uncertain:true});
    const down=(async()=>{throw new Error('offline');}) as typeof fetch;
    expect(await submitPreference(down,'Kullanıcı tercihi: Kısa yaz')).toMatchObject({ok:false,uncertain:true});
    let called=false;const spy=(async()=>{called=true;return new Response('{}');}) as typeof fetch;
    expect((await submitPreference(spy,'kısa')).ok).toBe(false);
    expect((await submitPreference(spy,'Kullanıcı tercihi: şifrem abc')).ok).toBe(false);
    expect(called).toBe(false);
  });
  it('stores nothing until the user presses save, and can be dismissed',async()=>{
    let calls=0;let body='';
    const api=(async(_p:string,init?:RequestInit)=>{calls++;body=String(init!.body);return new Response(JSON.stringify({record:{id:'m2',content:'c'}}),{status:201});}) as typeof fetch;
    const article=newArticle();
    mountPreferenceOffer(article,{note:'Kullanıcı tercihi: Kısa yaz'},document,api);
    mountPreferenceOffer(article,{note:'ikinci'},document,api);
    expect(article.querySelectorAll('.hafize-preference-offer')).toHaveLength(1);
    expect(calls).toBe(0);
    const area=article.querySelector('textarea') as unknown as {value:string};area.value='Kullanıcı tercihi: Çok kısa yaz';
    const [save]=[...article.querySelectorAll('button')];
    save!.click();
    await new Promise(r=>setTimeout(r,0));await new Promise(r=>setTimeout(r,0));
    expect(calls).toBe(1);
    expect(JSON.parse(body).content).toBe('Kullanıcı tercihi: Çok kısa yaz');
    expect(article.querySelector('[role="status"]')!.textContent).toContain('kaydettim');
    const other=newArticle();
    mountPreferenceOffer(other,{note:'Kullanıcı tercihi: Kısa yaz'},document,api);
    [...other.querySelectorAll('button')][1]!.click();
    expect(other.querySelector('.hafize-preference-offer')).toBeNull();
    expect(calls).toBe(1);
  });
});
