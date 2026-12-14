import { describe, it, expect } from 'vitest';
import { createGeoCapabilities, buildCapabilitiesUrl, GeoCapabilitiesError } from './geo-capabilities.ts';

const xmlResponse = (body: string) => async () => new Response(body, { headers: { 'content-type': 'text/xml' } });

describe('geo-capabilities', () => {
  it('normalizes a service URL into a GetCapabilities request', () => {
    expect(buildCapabilitiesUrl('https://cbs.ankara.bel.tr/geoserver/wms?foo=bar').toString())
      .toBe('https://cbs.ankara.bel.tr/geoserver/wms?foo=bar&SERVICE=WMS&REQUEST=GetCapabilities');
    // Existing request/version params are normalized, not duplicated.
    expect(buildCapabilitiesUrl('https://x.tucbs.gov.tr/wfs?service=wfs&request=GetFeature&version=2.0.0', 'WFS').search)
      .toBe('?SERVICE=WFS&REQUEST=GetCapabilities&VERSION=2.0.0');
  });

  it('blocks SSRF against loopback and private hosts', () => {
    for (const url of ['http://127.0.0.1/wms', 'http://10.1.2.3/wfs', 'http://192.168.0.1/wms', 'http://localhost:8080/wms', 'http://169.254.1.1/wms', 'file:///etc/passwd', 'https://intranet.local/wms']) {
      expect(() => buildCapabilitiesUrl(url)).toThrow(GeoCapabilitiesError);
    }
  });

  it('summarizes a WMS capabilities document with nested layers', async () => {
    const wms = '<?xml version="1.0"?><WMS_Capabilities version="1.3.0"><Service><Title>TUCBS Adres WMS</Title><Abstract>Ulusal adres servisi</Abstract></Service><Capability><Request><GetMap><Format>image/png</Format><Format>image/jpeg</Format></GetMap><GetFeatureInfo/></Request><Layer><Title>Kok</Title><Layer queryable="1"><Name>adres:bina</Name><Title>Bina</Title><CRS>EPSG:4326</CRS><CRS>EPSG:5253</CRS></Layer><Layer queryable="1"><Name>adres:yol</Name><Title>Yol</Title><CRS>EPSG:4326</CRS></Layer></Layer></Capability></WMS_Capabilities>';
    const r = await createGeoCapabilities({ fetchImpl: xmlResponse(wms) as typeof fetch }).capabilities({ url: 'https://ornek.tucbs.gov.tr/wms' });
    expect(r.service).toBe('WMS');
    expect(r.version).toBe('1.3.0');
    expect(r.title).toBe('TUCBS Adres WMS');
    expect(r.operations).toEqual(['GetMap', 'GetFeatureInfo']);
    expect(r.outputFormats).toEqual(['image/png', 'image/jpeg']);
    expect(r.layers).toEqual([
      { name: 'adres:bina', title: 'Bina', crs: ['EPSG:4326', 'EPSG:5253'], queryable: true },
      { name: 'adres:yol', title: 'Yol', crs: ['EPSG:4326'], queryable: true },
    ]);
  });

  it('summarizes a WFS capabilities document (feature types)', async () => {
    const wfs = '<?xml version="1.0"?><wfs:WFS_Capabilities xmlns:wfs="x" version="2.0.0"><ows:ServiceIdentification><ows:Title>TUCBS WFS</ows:Title></ows:ServiceIdentification><wfs:FeatureTypeList><wfs:FeatureType><wfs:Name>parsel</wfs:Name><wfs:Title>Parsel</wfs:Title><wfs:DefaultCRS>urn:ogc:def:crs:EPSG::5253</wfs:DefaultCRS></wfs:FeatureType></wfs:FeatureTypeList></wfs:WFS_Capabilities>';
    const r = await createGeoCapabilities({ fetchImpl: xmlResponse(wfs) as typeof fetch }).capabilities({ url: 'https://x.tucbs.gov.tr/wfs', service: 'WFS' });
    expect(r.service).toBe('WFS');
    expect(r.layers).toEqual([{ name: 'parsel', title: 'Parsel', crs: ['urn:ogc:def:crs:EPSG::5253'] }]);
  });

  it('surfaces an OGC ServiceException instead of an empty summary', async () => {
    const ex = '<?xml version="1.0"?><ServiceExceptionReport><ServiceException code="InvalidParameter">Gecersiz katman</ServiceException></ServiceExceptionReport>';
    await expect(createGeoCapabilities({ fetchImpl: xmlResponse(ex) as typeof fetch }).capabilities({ url: 'https://x.tucbs.gov.tr/wms' }))
      .rejects.toMatchObject({ code: expect.stringContaining('GEO_SERVICE_EXCEPTION') });
  });

  it('rejects an HTML page that is not a capabilities document', async () => {
    const html = async () => new Response('<!doctype html><html><body>Not found</body></html>', { headers: { 'content-type': 'text/html' } });
    await expect(createGeoCapabilities({ fetchImpl: html as typeof fetch }).capabilities({ url: 'https://x.tucbs.gov.tr/wms' }))
      .rejects.toMatchObject({ code: 'GEO_NOT_A_CAPABILITIES_DOCUMENT' });
  });

  it('checks every service in a batch without inferring from a sample', async () => {
    const calls: string[] = [];
    const fetchImpl = async (input: URL | RequestInfo) => {
      const url = String(input); calls.push(url);
      if (url.includes('/broken/')) return new Response('bad', { status: 500 });
      return new Response('<?xml version="1.0"?><WMS_Capabilities version="1.3.0"><Service><Title>OK</Title></Service><Capability><Request><GetMap><Format>image/png</Format></GetMap></Request></Capability></WMS_Capabilities>', { headers: { 'content-type': 'text/xml' } });
    };
    const result = await createGeoCapabilities({ fetchImpl: fetchImpl as typeof fetch }).batch({ services: [
      { label: 'A', url: 'https://x.tucbs.gov.tr/a/wms', service: 'WMS' },
      { label: 'B', url: 'https://x.tucbs.gov.tr/broken/wms', service: 'WMS' },
      { label: 'C', url: 'https://x.tucbs.gov.tr/c/wms', service: 'WMS' },
    ] });
    expect(calls).toHaveLength(3);
    expect(result).toMatchObject({ total: 3, working: 2, failed: 1, complete: true, networkPerspective: 'hafize_server' });
    expect((result.results as Record<string, unknown>[]).map(item => item.ok)).toEqual([true, false, true]);
    expect((result.results as Record<string, unknown>[])[1]).toMatchObject({ classification: 'hafize_server_access_failed', networkPerspective: 'hafize_server' });
    expect(result).toMatchObject({ requiredWording: 'Hafize sunucusundan erişilemedi', forbiddenWording: 'çalışmıyor' });
  });

  it('refuses addresses that only look public, through the production fetch', async () => {
    const geo = createGeoCapabilities();
    for (const url of ['http://[::ffff:7f00:1]/wms', 'http://[::ffff:a9fe:a9fe]/wms', 'http://0x7f.1/wms']) {
      await expect(geo.capabilities({ url })).rejects.toMatchObject({ code: expect.stringMatching(/^GEO_(BLOCKED_HOST|INVALID_URL)$/) });
    }
  });

  it('keeps at most three requests per map server in flight while other hosts proceed', async () => {
    const active = new Map<string, number>(); const peak = new Map<string, number>(); let overall = 0; let overallPeak = 0;
    const capsXml = '<WMS_Capabilities version="1.3.0"><Service><Title>T</Title></Service><Capability><Layer><Name>a</Name></Layer></Capability></WMS_Capabilities>';
    const fetchImpl = async (input: string | URL) => {
      const host = new URL(String(input)).host;
      active.set(host, (active.get(host) ?? 0) + 1); overall += 1;
      peak.set(host, Math.max(peak.get(host) ?? 0, active.get(host)!)); overallPeak = Math.max(overallPeak, overall);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active.set(host, active.get(host)! - 1); overall -= 1;
      return new Response(capsXml, { headers: { 'content-type': 'text/xml' } });
    };
    const services = [...Array.from({ length: 12 }, (_, i) => ({ url: 'https://harita.ornek.gov.tr/wms?l=' + i })), ...Array.from({ length: 6 }, (_, i) => ({ url: 'https://cbs.diger.gov.tr/wms?l=' + i }))];
    const result = await createGeoCapabilities({ fetchImpl: fetchImpl as typeof fetch }).batch({ services });
    expect(result).toMatchObject({ total: 18, working: 18, failed: 0, notTested: 0, complete: true });
    expect(peak.get('harita.ornek.gov.tr')).toBeLessThanOrEqual(3);
    expect(peak.get('cbs.diger.gov.tr')).toBeLessThanOrEqual(3);
    expect(overallPeak).toBeGreaterThan(3);
  });

  it('reports services it had no time to try as not tested, never as failed or done', async () => {
    let clock = 0;
    const fetchImpl = async () => { clock += 60_000; return new Response('<WMS_Capabilities version="1.3.0"><Service><Title>T</Title></Service></WMS_Capabilities>', { headers: { 'content-type': 'text/xml' } }); };
    const services = Array.from({ length: 5 }, (_, i) => ({ url: 'https://harita.ornek.gov.tr/wms?l=' + i }));
    const result = await createGeoCapabilities({ fetchImpl: fetchImpl as typeof fetch, now: () => clock }).batch({ services }) as Record<string, any>;
    expect(result.complete).toBe(false);
    expect(result.notTested).toBeGreaterThan(0);
    expect(result.working + result.failed + result.notTested).toBe(5);
    expect(result.results.filter((item: any) => item.code === 'GEO_NOT_TESTED_TIME_LIMIT').every((item: any) => item.tested === false && item.ok === false)).toBe(true);
    expect(result.incompleteReason).toContain('denenmedi');
  });
});
