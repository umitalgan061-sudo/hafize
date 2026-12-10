import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {classifyRequest,SHELL_ASSETS} from '../public/sw-policy.ts';
const read=(name:string)=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
describe('local map and installed layouts',()=>{
  it('uses actual public regional boundaries and city data',()=>{
    const region=JSON.parse(read('map-region-50m.geojson'));
    expect(region.features.length).toBeGreaterThanOrEqual(20);
    expect(region.features.find((f:any)=>f.properties.iso2==='TR')?.geometry.coordinates.length).toBeGreaterThan(0);
    const cities=JSON.parse(read('map-places-50m.json'));
    expect(cities.length).toBeGreaterThan(1000);
    expect(cities.find((p:any)=>p.name==='Ankara')).toMatchObject({capital:true});
    expect(read('typed/admin-console.ts')).not.toContain("geo-country-active");
    expect(read('account-console.css')).not.toContain(".geo-country-active");
  });
  it.each(['index.html','admin.html','member.html','privacy.html','terms.html','file-analysis.html','task-plan.html','studio.html'])('applies PWA layout to %s',name=>{
    const html=read(name);
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('/pwa-layout.css');
    expect(html).toContain('/manifest.webmanifest');
  });
  it('only caches public map assets, not account and admin API responses',()=>{
    const origin='https://hafize.example';
    expect(SHELL_ASSETS).toContain('/pwa-layout.css');
    expect(SHELL_ASSETS).toContain('/map-region-50m.geojson');
    expect(SHELL_ASSETS).not.toContain('/admin.html');
    for(const path of ['/api/admin/directory','/api/auth/session','/api/account/location-request']){
      expect(classifyRequest({method:'GET',url:origin+path,mode:'cors',headers:new Headers()},origin)).toBe('network-only');
    }
  });
});

  it('shows only actual fresh shared points and no country summaries',()=>{
    const admin=read('admin.html'),map=read('typed/admin-console.ts');
    expect(admin).not.toContain('id="geo-countries"');
    expect(map).not.toContain('countryCounts');
    expect(map).not.toContain('focusCountry');
    expect(map).toContain('rows.filter(r=>isFreshSharedPoint(r))');
    expect(map).toContain('if(!isDisplayableSharedPoint(row)&&onMissing)');
    expect(map).not.toContain('b.disabled=!shared');
  });


it('uses a targeted map lookup and exactly one selected-device street map',()=>{
 const admin=read('typed/admin-console.ts'),map=read('typed/street-map.ts');
 expect(admin).toContain("change('map',String(row.sub||'').split(':')[0])");
 expect(admin).toContain("controls.append(locationButton(devicePoint(row,record),current?");
 expect(admin).toContain('Konum isteği gönder');
 expect(admin).toContain('Konumu göster');
 expect(map).toContain('publicSelectionViewport(target,center,w,h,zoom)');
 expect(map).toContain('visibleTiles(center,w,h,zoom)');
 expect(admin).not.toContain('renderPrivatePoint');
 expect(admin).not.toContain('geo-private-point');
 expect(read('admin.html')).not.toContain('geo-private-point');
 expect(read('admin.html').match(/id="geo-map"/g)).toHaveLength(1);
 expect(admin).toContain("focusMapPending=true;geoScrollPending=true;renderMap(data)");
 expect(map).toContain('ownSelected?points.find');
});
it('sets installed-only viewport and gesture protection while preserving normal browser zoom',()=>{
 const init=read('theme-init.js'),css=read('pwa-layout.css');
 expect(init).toContain('maximum-scale=1,user-scalable=no');
 expect(init).toContain('navigator.standalone === true');
 expect(init).toContain(' : original');
 expect(init).toContain("['gesturestart','gesturechange','gestureend']");
 expect(init).toContain('e.touches.length > 1');
 expect(css).toContain('touch-action:pan-x pan-y');
 expect(css).toContain('font-size:max(16px,1em)');
});

it('blocks pinch and zoom shortcuts only in installed mode without blocking single-finger gestures',()=>{
 const handlers=new Map<string,(e:any)=>void>(),winHandlers=new Map<string,()=>void>();
 const modes={matches:true,addEventListener:(_name:string,fn:()=>void)=>winHandlers.set('mode',fn)};
 const original='width=device-width,initial-scale=1,viewport-fit=cover',viewport={content:original};
 const root={dataset:{},toggleAttribute:()=>{}};
 runInNewContext(read('theme-init.js'),{location:{hostname:'hafize.example'},localStorage:{getItem:()=>null},navigator:{},matchMedia:()=>modes,window:{matchMedia:()=>modes,addEventListener:(name:string,fn:()=>void)=>winHandlers.set(name,fn)},document:{documentElement:root,querySelector:()=>viewport,addEventListener:(name:string,fn:(e:any)=>void)=>handlers.set(name,fn)}});
 expect(viewport.content).toContain('maximum-scale=1');
 function blocked(name:string,fields:Record<string,unknown>={}){
  let prevented=false;handlers.get(name)?.({cancelable:true,preventDefault:()=>{prevented=true},...fields});return prevented;
 }
 expect(blocked('touchstart',{touches:[{}]})).toBe(false);
 expect(blocked('touchmove',{touches:[{},{}]})).toBe(true);
 expect(blocked('gesturestart')).toBe(true);
 expect(blocked('wheel',{ctrlKey:true})).toBe(true);
 expect(blocked('wheel',{ctrlKey:false})).toBe(false);
 expect(blocked('keydown',{ctrlKey:true,key:'+'})).toBe(true);
 expect(blocked('keydown',{ctrlKey:false,key:'+'})).toBe(false);
 modes.matches=false;winHandlers.get('mode')?.();
 expect(viewport.content).toBe(original);
 expect(blocked('touchmove',{touches:[{},{}]})).toBe(false);
});

it('keeps owner-device requests scoped to the current installation and location opt-in',()=>{
 const panel=read('typed/owner-device-panel.ts'),admin=read('typed/admin-console.ts');
 expect(read('typed/legacy/settings-workspace.ts')).toContain("deviceLocation.control.id = 'ownerDeviceSettings'");
 expect(read('admin.html')).toContain('id="ownerDeviceSettings"');
 expect(read('typed/auth.ts')).toContain('startOwnerDevicePanel');
 expect(admin).toContain('record.ref===currentOwnerDeviceRef()');
 expect(admin).toContain('if(current){await openOwnerDevicePanel();return;}');
 expect(panel).toContain("if(action==='share'||action==='share_persistent')");
 expect(panel.match(/navigator\.geolocation\.getCurrentPosition/g)).toHaveLength(2);
 expect(panel).not.toContain('watchPosition');
 expect(panel).toContain("permission.state!=='granted'||!eligible()");
 expect(panel).toContain("action:'refresh_persistent',consent:original.consent");
 expect(panel).toContain('!document.hidden');
 expect(panel).toContain("original.request.state==='pending'?{at:original.request.at}");
 expect(panel).toContain('if(!document.hidden)');
 expect(panel).toContain('session.admin!==true');
});

it('keeps location controls out of navigation while exposing active sharing and local revocation',()=>{
 const index=read('index.html'),admin=read('admin.html'),panel=read('typed/owner-device-panel.ts');
 const sidebar=index.slice(index.indexOf('<aside class="sidebar"'),index.indexOf('</aside>'));
 expect(sidebar).not.toContain('ownerDeviceSettings');
 expect(index).not.toContain('id="ownerDeviceSettings"');
 const settings=read('typed/legacy/settings-workspace.ts');
 expect(settings).toContain('Bu cihazın konum paylaşımı');
 expect(settings).toContain('legal.append(deviceLocation.row)');
 expect(panel).toContain("window.addEventListener('hafize:settings-admin-ready',mountEntry)");
 expect(panel).toContain("settingsRow.hidden=!state");
 expect(admin.slice(admin.indexOf('id="geo-panel"'))).toContain('id="ownerDeviceSettings"');
 expect(panel).toContain('Konum paylaşımı açık · Yönet');
 expect(panel).toContain("button('Paylaşımı kaldır',()=>void act('clear'))");
 expect(read('typed/admin-console.ts')).toContain("{action:'share_persistent',...body");
});

it('separates a Gmail identity and individual device cards without implying physical hardware count or live tracking',()=>{
 const admin=read('typed/admin-console.ts'),css=read('account-console.css');
 expect(admin).toContain("accountCaption.textContent='GMAIL HESABI'");
 expect(admin).toContain("'Bu hesaba bağlı '+total+' cihaz kaydı'");
 expect(admin).toContain('aynı fiziksel cihazda birden fazla kayıt olabilir');
 expect(admin).toContain("'Güncel paylaşılan konum':'Son bilinen konum'");
 expect(admin).toContain('Cihaz sahibinin konum izni gerekir.');
 expect(css).toContain('.device-card-header');expect(css).toContain('[data-location-state=retained]');
});
