import {describe,expect,it} from 'vitest';
import {createBrowserAgentPolicy,redactNetworkEntry,allowedUrl} from './browser-agent-policy.ts';

const field=(name:string,extra:Record<string,string>={})=>({role:'textbox',name,...extra});
describe('browser agent policy',()=>{
  it('navigates only to https hosts the user allowed, never private or look-alike hosts',()=>{
    const p=createBrowserAgentPolicy({allowedHosts:['ankara.bel.tr']});
    expect(p.decide({kind:'navigate',url:'https://kentrehberi.ankara.bel.tr/'}).verdict).toBe('allow');
    for(const url of ['http://kentrehberi.ankara.bel.tr/','https://ankara.bel.tr.evil.com/','https://evilankara.bel.tr/','https://127.0.0.1/','https://u:p@ankara.bel.tr/','https://ankara.bel.tr:8443/','javascript:alert(1)'])
      expect(p.decide({kind:'navigate',url}).code,url).toBe('BROWSER_HOST_NOT_ALLOWED');
    expect(createBrowserAgentPolicy({allowedHosts:['10.0.0.1','localhost']}).hosts).toEqual([]);
    expect(allowedUrl('https://x.local/',['local'])).toBeNull();
  });
  it('never types into passwords, payment, identity or one-time code fields',()=>{
    const p=createBrowserAgentPolicy({allowedHosts:['example.com']});
    for(const target of [field('E-posta',{inputType:'password'}),field('Kart numarası'),field('x',{autocomplete:'cc-number'}),field('Kod',{autocomplete:'one-time-code'}),field('TC Kimlik No'),field('IBAN'),field('Şifre')])
      expect(p.decide({kind:'type',target,text:'1234'}).code).toBe('BROWSER_SENSITIVE_FIELD');
    expect(p.decide({kind:'type',target:field('Mahalle ara'),text:'Kızılay'}).verdict).toBe('allow');
  });
  it('asks the user before consequential clicks, submits, uploads and downloads',()=>{
    const p=createBrowserAgentPolicy({allowedHosts:['example.com']});
    for(const name of ['Gönder','Satın al','Siparişi tamamla','Hesabı sil','Place order','Kabul ediyorum'])
      expect(p.decide({kind:'click',target:{role:'button',name}}).verdict,name).toBe('approve');
    expect(p.decide({kind:'click',target:{role:'button',name:'Ara',inputType:'submit'}}).verdict).toBe('approve');
    expect(p.decide({kind:'submit',target:{role:'form',name:'Arama'}}).verdict).toBe('approve');
    expect(p.decide({kind:'upload',target:{role:'button',name:'Dosya'}}).code).toBe('BROWSER_UPLOAD_NEEDS_APPROVAL');
    expect(p.decide({kind:'download',url:'https://example.com/a.pdf'}).verdict).toBe('approve');
    expect(p.decide({kind:'click',target:{role:'tab',name:'Katmanlar'}}).verdict).toBe('allow');
  });
  it('does not work captcha or human checks',()=>{
    const p=createBrowserAgentPolicy({allowedHosts:['example.com']});
    expect(p.decide({kind:'click',target:{role:'checkbox',name:"I'm not a robot"}}).code).toBe('BROWSER_CHALLENGE_NOT_BYPASSED');
    expect(p.decide({kind:'click',target:{role:'checkbox',name:'Robot değilim'}}).code).toBe('BROWSER_CHALLENGE_NOT_BYPASSED');
  });
  it('emergency stop denies every later step and budgets bound the session',()=>{
    let t=0;const p=createBrowserAgentPolicy({allowedHosts:['example.com'],maxPerMinute:2,maxPerSession:3,now:()=>t});
    p.record();p.record();
    expect(p.decide({kind:'scroll',dy:100}).code).toBe('BROWSER_ACTION_BUDGET');
    t=61_000;expect(p.decide({kind:'scroll',dy:100}).verdict).toBe('allow');p.record();
    expect(p.decide({kind:'scroll',dy:100}).code).toBe('BROWSER_ACTION_BUDGET');
    const q=createBrowserAgentPolicy({allowedHosts:['example.com']});q.stop();
    expect(q.decide({kind:'navigate',url:'https://example.com/'}).code).toBe('BROWSER_EMERGENCY_STOPPED');
  });
  it('network inspector hides cookies, tokens and keys',()=>{
    const out=redactNetworkEntry({method:'get',url:'https://a.example.com/x?api_key=SECRET1&layer=5&access_token=SECRET2#frag',status:200,type:'xhr',requestHeaders:{Authorization:'Bearer SECRET3',Cookie:'s=SECRET4',Accept:'application/json'},responseHeaders:{'Set-Cookie':'s=SECRET5','Content-Type':'application/json'}});
    expect(JSON.stringify(out)).not.toMatch(/SECRET/);
    expect(out.url).toContain('layer=5');
    expect(out.requestHeaders.accept).toBe('application/json');
  });
});
