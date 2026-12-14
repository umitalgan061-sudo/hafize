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

  describe('layer check', () => {
    const wms = '<?xml version="1.0"?><WMS_Capabilities version="1.3.0"><Service><Title>Kent</Title></Service><Capability><Request><GetMap><Format>image/jpeg</Format><Format>image/png</Format></GetMap></Request><Layer><Title>Kok</Title><EX_GeographicBoundingBox><westBoundLongitude>32.5</westBoundLongitude><eastBoundLongitude>33.1</eastBoundLongitude><southBoundLatitude>39.7</southBoundLatitude><northBoundLatitude>40.1</northBoundLatitude></EX_GeographicBoundingBox><Layer><Name>bina</Name><Title>Bina</Title></Layer><Layer><Name>yol</Name><Title>Yol</Title></Layer><Layer><Name>park</Name><Title>Park</Title></Layer></Layer></Capability></WMS_Capabilities>';
    const fakeServer = (capabilities: string, probe: (url: URL) => Response | Promise<Response>, seen: URL[] = []) => (async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.searchParams.get('REQUEST') === 'GetCapabilities') return new Response(capabilities, { headers: { 'content-type': 'text/xml' } });
      seen.push(url);
      return probe(url);
    }) as typeof fetch;

    it('probes every WMS layer with one small read-only GetMap and reports each result', async () => {
      const seen: URL[] = [];
      const fetchImpl = fakeServer(wms, (url) => {
        const layer = url.searchParams.get('LAYERS');
        if (layer === 'bina') return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } });
        if (layer === 'yol') return new Response('<ServiceExceptionReport><ServiceException>Layer yol not queryable</ServiceException></ServiceExceptionReport>', { headers: { 'content-type': 'application/vnd.ogc.se_xml' } });
        return new Response('down', { status: 503 });
      }, seen);
      const r: any = await createGeoCapabilities({ fetchImpl }).layerCheck({ url: 'https://harita.ornek.gov.tr/wms' });
      expect(r.layerCount).toBe(3);
      expect(r.results.map((x: any) => [x.name, x.ok, x.code])).toEqual([['bina', true, undefined], ['yol', false, 'GEO_LAYER_SERVICE_EXCEPTION'], ['park', false, 'GEO_LAYER_HTTP_503']]);
      expect(r.results[1].message).toContain('not queryable');
      expect(r).toMatchObject({ working: 1, failed: 2, notTested: 0, complete: true, nextOffset: null });
      expect(seen).toHaveLength(3);
      for (const url of seen) {
        expect(url.host).toBe('harita.ornek.gov.tr');
        expect(url.searchParams.get('REQUEST')).toBe('GetMap');
        expect(url.searchParams.get('CRS')).toBe('CRS:84');
        expect(url.searchParams.get('WIDTH')).toBe('16');
        expect(url.searchParams.get('FORMAT')).toBe('image/png');
        // Children inherit the parent's geographic bounding box.
        expect(url.searchParams.get('BBOX')).toBe('32.5,39.7,33.1,40.1');
      }
    });

    it('pages through many layers and says plainly when the rest still needs checking', async () => {
      const types = Array.from({ length: 5 }, (_, i) => `<FeatureType><Name>k${i}</Name><Title>K${i}</Title></FeatureType>`).join('');
      const wfs = `<?xml version="1.0"?><WFS_Capabilities version="2.0.0"><FeatureTypeList>${types}</FeatureTypeList></WFS_Capabilities>`;
      const seen: URL[] = [];
      const fetchImpl = fakeServer(wfs, () => new Response('<FeatureCollection numberReturned="1"/>', { headers: { 'content-type': 'text/xml' } }), seen);
      const geo = createGeoCapabilities({ fetchImpl });
      const first: any = await geo.layerCheck({ url: 'https://harita.ornek.gov.tr/wfs', service: 'WFS', limit: 2 });
      expect(first.results.map((x: any) => x.name)).toEqual(['k0', 'k1']);
      expect(first).toMatchObject({ layerCount: 5, nextOffset: 2, complete: false });
      expect(first.continueNote).toContain('offset=2');
      expect(seen[0]!.searchParams.get('TYPENAMES')).toBe('k0');
      expect(seen[0]!.searchParams.get('COUNT')).toBe('1');
      const last: any = await geo.layerCheck({ url: 'https://harita.ornek.gov.tr/wfs', service: 'WFS', offset: 4, limit: 2 });
      expect(last.results.map((x: any) => x.name)).toEqual(['k4']);
      expect(last).toMatchObject({ nextOffset: null, complete: true, working: 1 });
    });

    it('keeps at most two layer requests in flight against one map server', async () => {
      let inFlight = 0, peak = 0;
      const fetchImpl = fakeServer(wms, async () => {
        inFlight += 1; peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 30));
        inFlight -= 1;
        return new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } });
      });
      const r: any = await createGeoCapabilities({ fetchImpl }).layerCheck({ url: 'https://harita.ornek.gov.tr/wms' });
      expect(r.working).toBe(3);
      expect(peak).toBeLessThanOrEqual(2);
    });

    it('marks layers it had no time for as not tested', async () => {
      let clock = 0;
      const fetchImpl = fakeServer(wms, () => { clock += 100_000; return new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }); });
      const r: any = await createGeoCapabilities({ fetchImpl, now: () => clock }).layerCheck({ url: 'https://harita.ornek.gov.tr/wms' });
      expect(r.notTested).toBeGreaterThan(0);
      expect(r.complete).toBe(false);
      expect(r.working + r.failed + r.notTested).toBe(3);
      expect(r.results.filter((x: any) => x.tested === false).every((x: any) => x.code === 'GEO_NOT_TESTED_TIME_LIMIT' && x.ok === false)).toBe(true);
    });

    it('refuses services it cannot probe layer by layer', async () => {
      const wmts = '<?xml version="1.0"?><Capabilities version="1.0.0"><Contents><Layer><Identifier>a</Identifier></Layer></Contents></Capabilities>';
      await expect(createGeoCapabilities({ fetchImpl: xmlResponse(wmts) as typeof fetch }).layerCheck({ url: 'https://harita.ornek.gov.tr/wmts', service: 'WMTS' })).rejects.toThrow(/GEO_LAYER_CHECK_UNSUPPORTED_SERVICE/);
    });
  });
});
