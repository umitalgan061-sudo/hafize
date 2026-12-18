import { describe, expect, it } from 'vitest';
import { GeoComputeError, geoCompute } from './geo-compute.ts';
import { executeNvidiaToolCall, getAllowedNvidiaTools } from './tool-runtime.ts';
import { loadAgentRegistry, resolveAgent } from './agent-runtime.mjs';

// Reference values come from pyproj 3 (PROJ 9) on the same inputs.
const near=(actual:number,expected:number,tol:number)=>expect(Math.abs(actual-expected)).toBeLessThanOrEqual(tol);
const fails=(args:Record<string,unknown>,code:string)=>{
  try{geoCompute(args);}catch(error){expect(error).toBeInstanceOf(GeoComputeError);expect((error as GeoComputeError).code).toBe(code);return;}
  throw new Error('expected '+code);
};

describe('geo_compute', () => {
  it('converts WGS 84 to TUREF TM30 and UTM 36N to the millimetre', () => {
    const tm30=geoCompute({action:'transform',from:'EPSG:4326',to:'EPSG:5254',points:[[32.8597,39.9334]]});
    near(tm30.points![0]![0]!,744455.953,0.002);near(tm30.points![0]![1]!,4426051.868,0.002);
    expect(tm30.note).toMatch(/TUREF/);
    const utm=geoCompute({action:'transform',from:'4326',to:'32636',points:[[32.8597,39.9334]]});
    near(utm.points![0]![0]!,488012.405,0.002);near(utm.points![0]![1]!,4420374.734,0.002);
    expect(utm.note).toBeUndefined();
    const south=geoCompute({action:'transform',from:'EPSG:4326',to:'EPSG:32736',points:[[33,-10]]});
    near(south.points![0]![0]!,500000,0.002);near(south.points![0]![1]!,8894587.509,0.002);
  });

  it('round-trips a projected point back to the same longitude and latitude', () => {
    const there=geoCompute({action:'transform',from:'EPSG:4326',to:'EPSG:5254',points:[[31.2,40.4],[29.01,41.02]]});
    const back=geoCompute({action:'transform',from:'EPSG:5254',to:'EPSG:4326',points:there.points});
    near(back.points![0]![0]!,31.2,1e-8);near(back.points![0]![1]!,40.4,1e-8);
    near(back.points![1]![0]!,29.01,1e-8);near(back.points![1]![1]!,41.02,1e-8);
    const web=geoCompute({action:'transform',from:'EPSG:4326',to:'EPSG:3857',points:[[0,0],[180,0]]});
    near(web.points![0]![0]!,0,0.001);near(web.points![1]![0]!,20037508.343,0.002);
  });

  it('measures geodesic distance and polygon area like pyproj', () => {
    const d=geoCompute({action:'distance',points:[[32.8597,39.9334],[28.9784,41.0082]]});
    near(d.metres!,350082.334,0.01);
    const legs=geoCompute({action:'distance',points:[[32.8597,39.9334],[28.9784,41.0082],[27.1428,38.4237]]});
    expect(legs.legs).toHaveLength(2);near(legs.legs![0]!,350082.334,0.01);
    const a=geoCompute({action:'area',points:[[32.80,39.90],[32.88,39.90],[32.88,39.96],[32.80,39.96]]});
    expect(Math.abs(a.squareMetres!-45557925.79)/45557925.79).toBeLessThan(1e-7);
    const big=geoCompute({action:'area',points:[[26,36],[45,36],[45,42],[26,42]]});
    expect(Math.abs(big.squareMetres!-1.0938776975e12)/1.0938776975e12).toBeLessThan(1e-4);
  });

  it('refuses ED50, unknown systems, bad points and bad actions with explicit codes', () => {
    fails({action:'transform',from:'EPSG:4326',to:'EPSG:2320',points:[[30,40]]},'GEO_DATUM_UNSUPPORTED');
    fails({action:'transform',from:'EPSG:4326',to:'EPSG:2154',points:[[30,40]]},'GEO_CRS_UNSUPPORTED');
    fails({action:'transform',from:'WGS84',to:'EPSG:5254',points:[[30,40]]},'GEO_CRS_INVALID');
    fails({action:'distance',points:[[30,40]]},'GEO_POINTS_INVALID');
    fails({action:'area',points:[[30,40],[31,40]]},'GEO_POINTS_INVALID');
    fails({action:'distance',points:[[200,40],[30,40]]},'GEO_OUT_OF_RANGE');
    fails({action:'buffer',points:[[30,40]]},'GEO_ACTION_INVALID');
  });

  it('is offered to Hafize only when the service is wired and returns its error code to the model', async () => {
    const registry=await loadAgentRegistry();
    const hafize=resolveAgent(registry,'hafize-general')!;
    expect(getAllowedNvidiaTools(hafize,{}).map(t=>t.function.name)).not.toContain('geo_compute');
    const services={geoCompute:async(args:Record<string,unknown>)=>geoCompute(args)};
    expect(getAllowedNvidiaTools(hafize,{services}).map(t=>t.function.name)).toContain('geo_compute');
    const call=(args:unknown)=>executeNvidiaToolCall(hafize,{id:'c1',type:'function',function:{name:'geo_compute',arguments:JSON.stringify(args)}},{services});
    const ok=await call({action:'distance',points:[[32.8597,39.9334],[28.9784,41.0082]]});
    expect(ok.ok).toBe(true);
    const bad=await call({action:'transform',from:'EPSG:4326',to:'EPSG:23036',points:[[30,40]]});
    expect(bad.ok).toBe(false);expect(bad.error).toBe('GEO_DATUM_UNSUPPORTED');
  });
});
