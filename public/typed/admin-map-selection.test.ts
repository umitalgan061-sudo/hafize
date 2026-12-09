import {describe,it,expect} from 'vitest';
import {isDisplayableSharedPoint,isFreshSharedPoint,centeredGeoViewport,GEO_FRESH_MS} from './admin-map-selection.ts';
describe('admin map shared location',()=>{
  const now=1800000000000;
  const point={loc_src:'precise',lat:39.9,lng:32.8,loc_at:now-5000};
  it('accepts only recent explicitly shared coordinates',()=>{
    expect(isFreshSharedPoint(point,now)).toBe(true);
    expect(isFreshSharedPoint({...point,loc_src:'ip'},now)).toBe(false);
    expect(isFreshSharedPoint({...point,loc_at:now-GEO_FRESH_MS-1},now)).toBe(false);
    expect(isFreshSharedPoint({...point,loc_at:now+1},now)).toBe(false);
    expect(isFreshSharedPoint({...point,lat:null},now)).toBe(false);
    expect(isFreshSharedPoint({...point,lng:181},now)).toBe(false);
    expect(isFreshSharedPoint({...point,loc_at:'invalid'},now)).toBe(false);
  });
  it('centers the selected region without leaving world bounds',()=>{
    const v=centeredGeoViewport(32.8,39.9,4);
    expect(v.x+v.w/2).toBeCloseTo(212.8);
    expect(v.y+v.h/2).toBeCloseTo(50.1);
    expect(centeredGeoViewport(180,90,4)).toEqual({x:356,y:0,w:4,h:2});
    expect(centeredGeoViewport(32.8,39.9,.01).w).toBe(.25);
    expect(centeredGeoViewport(180,90,.25)).toEqual({x:359.75,y:0,w:.25,h:.125});
    expect(centeredGeoViewport(0,0,999)).toEqual({x:0,y:0,w:360,h:180});
  });
});

it('renders stale persistent points without labeling them fresh',()=>{
 const now=1800000000000,point={loc_src:'precise',lat:39.9,lng:32.8,loc_at:now-900001};
 expect(isFreshSharedPoint(point,now)).toBe(false);
 expect(isDisplayableSharedPoint(point,now)).toBe(false);
 expect(isDisplayableSharedPoint({...point,loc_persistent:true},now)).toBe(true);
 expect(isDisplayableSharedPoint({...point,loc_persistent:true,loc_at:now-30*86400000-1},now)).toBe(false);
 expect(isDisplayableSharedPoint({...point,loc_persistent:true,loc_at:now+1},now)).toBe(false);
 expect(isDisplayableSharedPoint({...point,loc_persistent:true,loc_src:'ip'},now)).toBe(false);
});
