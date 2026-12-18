import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {chooseEngine,engineMessage,isMobileDevice,type EngineFacts} from './engine-manager.ts';

const facts=(over:{local?:Partial<EngineFacts['local']>;cloud?:Partial<EngineFacts['cloud']>;device?:Partial<EngineFacts['device']>}={}):EngineFacts=>({
  local:{paired:false,exercise:false,generalWeb:false,version:'unknown',...over.local},
  cloud:{configured:true,...over.cloud},
  device:{mobile:false,...over.device}
});
const paired={paired:true,exercise:true,generalWeb:true,version:'current' as const};

describe('engine manager',()=>{
  it('never offers the cloud worker for the general web, and says why',()=>{
    for(const cloud of [{configured:true},{configured:false}]){
      const c=chooseEngine('live-web',facts({cloud}));
      expect(c.ready).toBe(false);
      expect(c.engine).toBeNull();
      expect(c.alternatives.map(a=>a.engine)).not.toContain('cloud');
      expect(c.reason).toMatch(/Bulut motoru genel web için kapalı/);
    }
  });
  it('uses the paired companion for live tasks only when its probe says it can',()=>{
    expect(chooseEngine('live-web',facts({local:paired}))).toMatchObject({engine:'local',ready:true});
    const old=chooseEngine('live-web',facts({local:{...paired,exercise:false}}));
    expect(old).toMatchObject({engine:null,ready:false});
    expect(old.alternatives.map(a=>a.how).join(' ')).toMatch(/--handoff-test/);
    const noWeb=chooseEngine('live-web',facts({local:{...paired,generalWeb:false}}));
    expect(noWeb.reason).toMatch(/genel web kapalı/);
    expect(noWeb.alternatives[0]!.how).toMatch(/--no-general-web/);
  });
  it('tells a phone that the live tab needs the computer, instead of pretending',()=>{
    const c=chooseEngine('live-web',facts({local:paired,device:{mobile:true}}));
    expect(c).toMatchObject({engine:null,ready:false});
    expect(c.reason).toMatch(/telefon veya tabletten/);
    expect(c.alternatives.map(a=>a.engine)).toEqual(['chat','external']);
  });
  it('opens the city map locally first, then in the cloud, and reports a cloud without memory',()=>{
    expect(chooseEngine('map',facts({local:paired})).engine).toBe('local');
    expect(chooseEngine('map',facts()).engine).toBe('cloud');
    expect(chooseEngine('map',facts({cloud:{configured:true,memoryPressure:true}}))).toMatchObject({engine:null,ready:false});
    expect(chooseEngine('map',facts({cloud:{configured:false}})).reason).toMatch(/tanımlı değil/);
    expect(chooseEngine('map',facts({device:{mobile:true}})).alternatives.map(a=>a.engine)).toEqual(['external']);
  });
  it('flags an outdated companion with the update command',()=>{
    const c=chooseEngine('live-form',facts({local:{...paired,version:'outdated'}}));
    expect(c.ready).toBe(true);
    expect(engineMessage(c)).toMatch(/companion-update\.mjs/);
  });
  it('writes a message with the reason and at most two alternatives',()=>{
    const m=engineMessage(chooseEngine('live-web',facts()));
    expect(m).toMatch(/yerel motor bağlı değil/);
    expect(m).toMatch(/--handoff-test/);
    expect(m).toMatch(/sunucu sayfayı okuyup/);
    expect(m).not.toMatch(/Harici aç/);
  });
  it('detects phones and iPads, not touch laptops',()=>{
    expect(isMobileDevice({userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile'})).toBe(true);
    expect(isMobileDevice({userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',maxTouchPoints:5})).toBe(true);
    expect(isMobileDevice({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',maxTouchPoints:10})).toBe(false);
    expect(isMobileDevice(undefined)).toBe(false);
  });
  it('is the panel’s single source for live-tab start messages',()=>{
    const src=readFileSync(new URL('./browser-panel.ts',import.meta.url),'utf8');
    expect(src).toMatch(/engineMessage\(engineFor\('live-web'\)\)/);
    expect(src).not.toMatch(/önce yerel motoru bağlamalısın/);
  });
});

describe('engine manager with the owner cloud live tab',()=>{
  it('offers the cloud live tab only when the server turned general web on',()=>{
    expect(chooseEngine('live-web',facts({cloud:{configured:true,generalWeb:false}})).engine).toBeNull();
    const on=chooseEngine('live-web',facts({cloud:{configured:true,generalWeb:true}}));
    expect(on).toMatchObject({engine:'cloud',ready:true});
    expect(on.reason).not.toMatch(/kapalı/);
  });
  it('uses it on a phone and when the companion cannot open the web, but prefers a general-web companion',()=>{
    expect(chooseEngine('live-web',facts({cloud:{configured:true,generalWeb:true},device:{mobile:true}})).engine).toBe('cloud');
    expect(chooseEngine('live-web',facts({local:{...paired,generalWeb:false},cloud:{configured:true,generalWeb:true}})).engine).toBe('cloud');
    expect(chooseEngine('live-web',facts({local:paired,cloud:{configured:true,generalWeb:true}})).engine).toBe('local');
  });
  it('does not offer it under memory pressure',()=>{
    expect(chooseEngine('live-web',facts({cloud:{configured:true,generalWeb:true,memoryPressure:true}})).engine).toBeNull();
  });
});
