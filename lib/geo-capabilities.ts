// Fetches and summarizes an OGC web-service GetCapabilities document (WMS, WFS,
// WMTS, WCS, CSW) — including Turkey's TUCBS / national geoportal services — and
// returns a compact structured summary instead of the raw multi-megabyte XML, so
// the model can see a service's layers, operations, CRS and formats at a glance.
import { XMLParser } from 'fast-xml-parser';
import { fetchPublicResource, WebToolError } from './web-tools.ts';

export class GeoCapabilitiesError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 400) { super(code); this.name = 'GeoCapabilitiesError'; this.code = code; this.status = status; }
}

const FETCH_TIMEOUT_MS = 25_000;
// Batch checks hit production map servers: at most this many requests per host at once,
// and the whole batch stops starting new requests before the tool's own time limit.
const PER_HOST_PARALLEL = 3;
const BATCH_DEADLINE_MS = 100_000;
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_LAYERS = 300;
const KNOWN_SERVICES = new Set(['WMS', 'WFS', 'WMTS', 'WCS', 'CSW']);

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true, parseAttributeValue: false, trimValues: true });

const asArray = <T,>(value: T | T[] | undefined | null): T[] => value == null ? [] : Array.isArray(value) ? value : [value];
const text = (value: unknown): string => {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object' && '#text' in (value as Record<string, unknown>)) return String((value as Record<string, unknown>)['#text'] ?? '').trim();
  return typeof value === 'number' ? String(value) : '';
};

function assertSafeUrl(raw: unknown): URL {
  if (typeof raw !== 'string' || raw.length > 4096 || !raw.trim()) throw new GeoCapabilitiesError('GEO_INVALID_URL');
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new GeoCapabilitiesError('GEO_INVALID_URL'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new GeoCapabilitiesError('GEO_UNSUPPORTED_SCHEME');
  const host = url.hostname.toLowerCase();
  // Block loopback, link-local and private ranges to avoid SSRF against internal hosts.
  if (host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.internal') ||
      /^(?:127\.|10\.|169\.254\.|0\.)/.test(host) || /^192\.168\./.test(host) ||
      /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) || host === '[::1]' || /^fe80:/i.test(host) || /^f[cd][0-9a-f]{2}:/i.test(host)) {
    throw new GeoCapabilitiesError('GEO_BLOCKED_HOST', 403);
  }
  return url;
}

function detectServiceFromUrl(url: URL): string | null {
  const existing = [...url.searchParams].find(([k]) => k.toLowerCase() === 'service');
  if (existing && KNOWN_SERVICES.has(existing[1].toUpperCase())) return existing[1].toUpperCase();
  const path = url.pathname.toLowerCase();
  for (const svc of KNOWN_SERVICES) if (path.includes('/' + svc.toLowerCase()) || path.endsWith(svc.toLowerCase())) return svc;
  if (/wmts/.test(path)) return 'WMTS';
  return null;
}

export function buildCapabilitiesUrl(raw: unknown, service?: string, version?: string): URL {
  const url = assertSafeUrl(raw);
  const svc = (typeof service === 'string' && KNOWN_SERVICES.has(service.toUpperCase()) ? service.toUpperCase() : null) || detectServiceFromUrl(url) || 'WMS';
  // Rebuild the query so an existing REQUEST/SERVICE/VERSION (any casing) is normalized.
  const existingVersion = [...url.searchParams].find(([k]) => k.toLowerCase() === 'version')?.[1];
  const keep = new URLSearchParams();
  for (const [k, v] of url.searchParams) if (!['service', 'request', 'version'].includes(k.toLowerCase())) keep.append(k, v);
  keep.set('SERVICE', svc);
  keep.set('REQUEST', 'GetCapabilities');
  const chosenVersion = typeof version === 'string' && version ? version : existingVersion;
  if (chosenVersion && /^\d+\.\d+(?:\.\d+)?$/.test(chosenVersion)) keep.set('VERSION', chosenVersion);
  url.search = keep.toString();
  return url;
}

function rootInfo(doc: Record<string, unknown>): { root: Record<string, unknown>; service: string; version: string } {
  const rootKey = Object.keys(doc).find(k => k !== '?xml') || '';
  const root = (doc[rootKey] && typeof doc[rootKey] === 'object' ? doc[rootKey] : {}) as Record<string, unknown>;
  const name = rootKey.toLowerCase();
  const service = name.includes('wfs') ? 'WFS'
    : name.includes('wmt_ms') || name.includes('wms') ? 'WMS'
    : name.includes('csw') ? 'CSW'
    : name.includes('wcs') ? 'WCS'
    : text((root as Record<string, unknown>)['@_service']) || (name === 'capabilities' ? 'WMTS' : '');
  return { root, service: (KNOWN_SERVICES.has(service.toUpperCase()) ? service.toUpperCase() : service || 'UNKNOWN'), version: text((root as Record<string, unknown>)['@_version']) };
}

function serviceMeta(root: Record<string, unknown>): { title: string; abstract: string; provider: string } {
  const si = (root.ServiceIdentification || {}) as Record<string, unknown>;
  const svc = (root.Service || {}) as Record<string, unknown>;
  const sp = (root.ServiceProvider || {}) as Record<string, unknown>;
  return {
    title: text(si.Title) || text(svc.Title) || '',
    abstract: text(si.Abstract) || text(svc.Abstract) || '',
    provider: text(sp.ProviderName) || text((svc.ContactInformation as Record<string, unknown>)?.ContactPersonPrimary) || '',
  };
}

function operations(root: Record<string, unknown>): string[] {
  const om = (root.OperationsMetadata || {}) as Record<string, unknown>;
  const ops = asArray(om.Operation as Record<string, unknown>[]).map(o => text(o['@_name'])).filter(Boolean);
  if (ops.length) return ops;
  // WMS 1.x lists request types as element names under Capability/Request.
  const req = ((root.Capability as Record<string, unknown>)?.Request || {}) as Record<string, unknown>;
  return Object.keys(req).filter(k => !k.startsWith('@_'));
}

function flattenWmsLayers(layer: unknown, out: { name: string; title: string; crs: string[]; queryable: boolean }[]): void {
  for (const l of asArray(layer) as Record<string, unknown>[]) {
    const name = text(l.Name);
    if (name) out.push({ name, title: text(l.Title), crs: asArray((l.CRS ?? l.SRS) as string[]).map(text).filter(Boolean).slice(0, 8), queryable: text(l['@_queryable']) === '1' });
    if (out.length >= MAX_LAYERS) return;
    flattenWmsLayers(l.Layer as Record<string, unknown>, out);
    if (out.length >= MAX_LAYERS) return;
  }
}

function layers(service: string, root: Record<string, unknown>): { name: string; title: string; crs?: string[] }[] {
  if (service === 'WMS') {
    const out: { name: string; title: string; crs: string[]; queryable: boolean }[] = [];
    flattenWmsLayers((root.Capability as Record<string, unknown>)?.Layer as Record<string, unknown>, out);
    return out;
  }
  if (service === 'WFS') {
    const list = ((root.FeatureTypeList as Record<string, unknown>)?.FeatureType) as Record<string, unknown>[] | undefined;
    return asArray(list).slice(0, MAX_LAYERS).map(f => ({ name: text(f.Name), title: text(f.Title), crs: [text(f.DefaultCRS ?? f.DefaultSRS)].filter(Boolean) }));
  }
  if (service === 'WMTS') {
    const list = ((root.Contents as Record<string, unknown>)?.Layer) as Record<string, unknown>[] | undefined;
    return asArray(list).slice(0, MAX_LAYERS).map(l => ({ name: text(l.Identifier), title: text(l.Title) }));
  }
  if (service === 'WCS') {
    const summ = ((root.Contents as Record<string, unknown>)?.CoverageSummary ?? root.ContentMetadata) as Record<string, unknown>[] | undefined;
    return asArray(summ).slice(0, MAX_LAYERS).map(c => ({ name: text((c as Record<string, unknown>).CoverageId ?? (c as Record<string, unknown>).CoverageOfferingBrief) , title: text((c as Record<string, unknown>).Title) }));
  }
  return [];
}

function outputFormats(service: string, root: Record<string, unknown>): string[] {
  if (service === 'WMS') {
    const getMap = ((root.Capability as Record<string, unknown>)?.Request as Record<string, unknown>)?.GetMap as Record<string, unknown>;
    return asArray(getMap?.Format as string[]).map(text).filter(Boolean).slice(0, 20);
  }
  if (service === 'WFS') {
    const om = (root.OperationsMetadata || {}) as Record<string, unknown>;
    const getFeature = asArray(om.Operation as Record<string, unknown>[]).find(o => text(o['@_name']) === 'GetFeature');
    const params = asArray(getFeature?.Parameter as Record<string, unknown>[]).find(p => text(p['@_name']) === 'outputFormat');
    const values = (params?.AllowedValues as Record<string, unknown>)?.Value ?? params?.Value;
    return asArray(values as string[]).map(text).filter(Boolean).slice(0, 20);
  }
  return [];
}

/** Production fetch: public addresses only, checked on every redirect and at connect time. */
const guardedFetch = ((input: string | URL, init?: RequestInit) => fetchPublicResource(String(input), { signal: init?.signal ?? undefined, maxBytes: MAX_BYTES, accept: 'application/xml,text/xml,*/*', userAgent: 'Hafize-GeoCapabilities/1.0' })) as typeof fetch;

// Layer probes: small, read-only requests, two at a time and spaced out, to one production server.
const LAYER_CHECK_DEFAULT = 60;
const LAYER_CHECK_MAX = 100;
const LAYER_CHECK_PARALLEL = 2;
const LAYER_CHECK_SPACING_MS = 250;
const LAYER_CHECK_DEADLINE_MS = 90_000;
const LAYER_PROBE_TIMEOUT_MS = 15_000;
const LAYER_PROBE_MAX_BYTES = 512 * 1024;
const guardedProbeFetch = ((input: string | URL, init?: RequestInit) => fetchPublicResource(String(input), { signal: init?.signal ?? undefined, maxBytes: LAYER_PROBE_MAX_BYTES, accept: 'image/*,application/xml,text/xml,application/json', userAgent: 'Hafize-GeoLayerCheck/1.0' })) as typeof fetch;

type LayerTarget = { name: string; title: string; bbox: [number, number, number, number] | null };

const num = (value: unknown): number => Number(text(value));
function wmsBbox(layer: Record<string, unknown>): [number, number, number, number] | null {
  const ex = layer.EX_GeographicBoundingBox as Record<string, unknown> | undefined;
  const box = ex ? [num(ex.westBoundLongitude), num(ex.southBoundLatitude), num(ex.eastBoundLongitude), num(ex.northBoundLatitude)]
    : layer.LatLonBoundingBox ? (['@_minx', '@_miny', '@_maxx', '@_maxy'] as const).map((k) => num((layer.LatLonBoundingBox as Record<string, unknown>)[k])) : null;
  if (!box || !box.every(Number.isFinite) || box[0]! >= box[2]! || box[1]! >= box[3]!) return null;
  return box as [number, number, number, number];
}

function layerTargets(service: string, root: Record<string, unknown>): LayerTarget[] {
  const out: LayerTarget[] = [];
  if (service === 'WMS') {
    // Bounding boxes are inherited from parent layers when a child omits its own.
    const walk = (layer: unknown, inherited: LayerTarget['bbox']) => {
      for (const l of asArray(layer) as Record<string, unknown>[]) {
        if (out.length >= MAX_LAYERS) return;
        const bbox = wmsBbox(l) || inherited;
        const name = text(l.Name);
        if (name) out.push({ name, title: text(l.Title), bbox });
        walk(l.Layer, bbox);
      }
    };
    walk((root.Capability as Record<string, unknown>)?.Layer, null);
    return out;
  }
  const list = ((root.FeatureTypeList as Record<string, unknown>)?.FeatureType) as Record<string, unknown>[] | undefined;
  return asArray(list).slice(0, MAX_LAYERS).map((f) => ({ name: text(f.Name), title: text(f.Title), bbox: null })).filter((f) => f.name);
}

function baseServiceUrl(requestUrl: URL): URL {
  const url = new URL(requestUrl);
  const keep = new URLSearchParams();
  for (const [k, v] of url.searchParams) if (!['service', 'request', 'version'].includes(k.toLowerCase())) keep.append(k, v);
  url.search = keep.toString();
  return url;
}

export function wmsProbeUrl(requestUrl: URL, version: string, target: LayerTarget, format: string): URL {
  const url = baseServiceUrl(requestUrl);
  const v13 = !/^1\.[01]/.test(version || '1.3.0');
  const [minx, miny, maxx, maxy] = target.bbox || [-180, -90, 180, 90];
  const p = url.searchParams;
  p.set('SERVICE', 'WMS'); p.set('REQUEST', 'GetMap'); p.set('VERSION', v13 ? '1.3.0' : '1.1.1');
  p.set('LAYERS', target.name); p.set('STYLES', ''); p.set(v13 ? 'CRS' : 'SRS', v13 ? 'CRS:84' : 'EPSG:4326');
  p.set('BBOX', [minx, miny, maxx, maxy].join(',')); p.set('WIDTH', '16'); p.set('HEIGHT', '16'); p.set('FORMAT', format); p.set('TRANSPARENT', 'TRUE');
  return url;
}

export function wfsProbeUrl(requestUrl: URL, version: string, typeName: string): URL {
  const url = baseServiceUrl(requestUrl);
  const v2 = /^2\./.test(version || '2.0.0');
  const p = url.searchParams;
  p.set('SERVICE', 'WFS'); p.set('REQUEST', 'GetFeature'); p.set('VERSION', v2 ? '2.0.0' : '1.1.0');
  p.set(v2 ? 'TYPENAMES' : 'TYPENAME', typeName); p.set(v2 ? 'COUNT' : 'MAXFEATURES', '1');
  return url;
}

export function createGeoCapabilities(options: { fetchImpl?: typeof fetch; now?: () => number } = {}) {
  const fetchImpl = options.fetchImpl || guardedFetch;
  const probeFetch = options.fetchImpl || guardedProbeFetch;
  const now = options.now || Date.now;
  async function loadCapabilities(input: { url?: unknown; service?: unknown; version?: unknown }): Promise<{ requestUrl: URL; root: Record<string, unknown>; service: string; version: string }> {
    const requestUrl = buildCapabilitiesUrl(input.url, typeof input.service === 'string' ? input.service : undefined, typeof input.version === 'string' ? input.version : undefined);
    let response: Response;
    try {
      response = await fetchImpl(requestUrl, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { Accept: 'application/xml,text/xml,*/*', 'User-Agent': 'Hafize-GeoCapabilities/1.0' } });
    } catch (error) {
      if (error instanceof WebToolError && error.code === 'WEB_ADDRESS_BLOCKED') throw new GeoCapabilitiesError('GEO_BLOCKED_HOST', 403);
      if (error instanceof WebToolError && error.code === 'WEB_RESPONSE_TOO_LARGE') throw new GeoCapabilitiesError('GEO_CAPABILITIES_TOO_LARGE', 413);
      if (error instanceof WebToolError && /^WEB_URL_/.test(error.code)) throw new GeoCapabilitiesError('GEO_INVALID_URL');
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || (error as { code?: string }).code === 'WEB_TIMEOUT');
      throw new GeoCapabilitiesError(timedOut ? 'GEO_SERVICE_TIMEOUT' : 'GEO_SERVICE_UNREACHABLE', 504);
    }
    if (!response.ok) throw new GeoCapabilitiesError('GEO_SERVICE_HTTP_' + response.status, response.status);
    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BYTES) { await response.body?.cancel().catch(() => {}); throw new GeoCapabilitiesError('GEO_CAPABILITIES_TOO_LARGE', 413); }
    const body = await response.text();
    if (body.length > MAX_BYTES * 2) throw new GeoCapabilitiesError('GEO_CAPABILITIES_TOO_LARGE', 413);
    if (!/<[^>]+(?:Capabilities|FeatureCollection|ExceptionReport)/i.test(body)) {
      if (/<(?:html|!doctype html)/i.test(body.slice(0, 200))) throw new GeoCapabilitiesError('GEO_NOT_A_CAPABILITIES_DOCUMENT', 422);
    }
    let doc: Record<string, unknown>;
    try { doc = parser.parse(body) as Record<string, unknown>; } catch { throw new GeoCapabilitiesError('GEO_CAPABILITIES_PARSE_FAILED', 502); }
    // Surface a service-side OGC ServiceException instead of a silent empty summary.
    const exceptionKey = Object.keys(doc).find(k => /exception/i.test(k));
    if (exceptionKey) {
      const ex = doc[exceptionKey] as Record<string, unknown>;
      throw new GeoCapabilitiesError('GEO_SERVICE_EXCEPTION: ' + (text((ex.Exception as Record<string, unknown>)?.ExceptionText) || text(ex.ServiceException) || text(ex.Exception) || 'service exception').slice(0, 200), 422);
    }
    return { requestUrl, ...rootInfo(doc) };
  }
  async function capabilities(input: { url?: unknown; service?: unknown; version?: unknown }): Promise<Record<string, unknown>> {
    const { requestUrl, root, service, version } = await loadCapabilities(input);
    const meta = serviceMeta(root);
    const allLayers = layers(service, root);
    return {
      requestUrl: requestUrl.toString(),
      networkPerspective: 'hafize_server',
      service,
      version: version || '',
      title: meta.title,
      abstract: meta.abstract.slice(0, 600),
      provider: meta.provider,
      operations: operations(root),
      outputFormats: outputFormats(service, root),
      layerCount: allLayers.length,
      layers: allLayers.slice(0, MAX_LAYERS),
      truncated: allLayers.length >= MAX_LAYERS,
    };
  }
  async function batch(input: { services?: unknown }): Promise<Record<string, unknown>> {
    if (!Array.isArray(input.services) || input.services.length < 1 || input.services.length > 100) throw new GeoCapabilitiesError('GEO_INVALID_BATCH');
    const items = input.services.map((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new GeoCapabilitiesError('GEO_INVALID_BATCH_ITEM');
      const value = item as Record<string, unknown>;
      return { index, label: typeof value.label === 'string' ? value.label.slice(0, 200) : '', url: value.url, service: value.service, version: value.version };
    });
    const results: Record<string, unknown>[] = new Array(items.length);
    const hostOf = (value: unknown) => { try { return new URL(String(value)).host.toLowerCase(); } catch { return ''; } };
    const hosts = items.map((item) => hostOf(item.url));
    const taken = new Array<boolean>(items.length).fill(false);
    const inFlight = new Map<string, number>();
    const started = now();
    let stoppedForTime = 0;
    const worker = async () => {
      while (taken.includes(false)) {
        // Next untaken item whose host is below its limit; never hammer one map server.
        const pick = taken.findIndex((done, index) => !done && (inFlight.get(hosts[index]!) ?? 0) < PER_HOST_PARALLEL);
        if (pick < 0) { await new Promise((resolve) => setTimeout(resolve, 25)); continue; }
        taken[pick] = true;
        const item = items[pick]!;
        if (now() - started > BATCH_DEADLINE_MS) {
          stoppedForTime += 1;
          results[item.index] = { index: item.index, label: item.label, ok: false, tested: false, code: 'GEO_NOT_TESTED_TIME_LIMIT', networkPerspective: 'hafize_server' };
          continue;
        }
        const host = hosts[pick]!;
        inFlight.set(host, (inFlight.get(host) ?? 0) + 1);
        try {
          const result = await capabilities(item);
          results[item.index] = { index: item.index, label: item.label, ok: true, ...result };
        } catch (error) {
          results[item.index] = { index: item.index, label: item.label, ok: false, classification: 'hafize_server_access_failed', networkPerspective: 'hafize_server', code: error instanceof GeoCapabilitiesError ? error.code : 'GEO_SERVICE_UNREACHABLE', status: error instanceof GeoCapabilitiesError ? error.status : 504 };
        } finally {
          inFlight.set(host, (inFlight.get(host) ?? 1) - 1);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, items.length) }, worker));
    const working = results.filter((item) => item.ok === true).length;
    return { total: results.length, working, failed: results.length - working - stoppedForTime, notTested: stoppedForTime, results, complete: stoppedForTime === 0, ...(stoppedForTime ? { incompleteReason: `${stoppedForTime} servis süre sınırı nedeniyle denenmedi; bunlar için sonuç yok, ayrı bir çağrıyla denenmeli.` } : {}), networkPerspective: 'hafize_server', requiredWording: 'Hafize sunucusundan erişilemedi', forbiddenWording: 'çalışmıyor', note: 'Her girdi ayrı ayrı Hafize sunucusunun ağından sınandı. Başlıkta, özette ve tabloda HTTP hatası için ASLA “çalışmıyor” deme; zorunlu ifade “Hafize sunucusundan erişilemedi”dir. Sonucu küresel servis durumu diye sunma. İstemci ağı, IP izin listesi veya veri merkezi engeli olabileceğini belirt.' };
  }
  async function layerCheck(input: { url?: unknown; service?: unknown; version?: unknown; offset?: unknown; limit?: unknown }): Promise<Record<string, unknown>> {
    const offset = Number.isInteger(input.offset) && (input.offset as number) >= 0 ? input.offset as number : 0;
    const limit = Number.isInteger(input.limit) ? Math.min(Math.max(input.limit as number, 1), LAYER_CHECK_MAX) : LAYER_CHECK_DEFAULT;
    const { requestUrl, root, service, version } = await loadCapabilities(input);
    if (service !== 'WMS' && service !== 'WFS') throw new GeoCapabilitiesError('GEO_LAYER_CHECK_UNSUPPORTED_SERVICE: ' + service, 422);
    const targets = layerTargets(service, root);
    const slice = targets.slice(offset, offset + limit);
    const results: Record<string, unknown>[] = new Array(slice.length);
    const started = now();
    let next = 0, lastStart = started - LAYER_CHECK_SPACING_MS, stoppedForTime = 0;
    const formats = outputFormats('WMS', root);
    const format = formats.find((f) => /png/i.test(f)) || formats.find((f) => /^image\//i.test(f)) || 'image/png';
    const worker = async () => {
      while (next < slice.length) {
        const index = next++;
        const target = slice[index]!;
        if (now() - started > LAYER_CHECK_DEADLINE_MS) {
          stoppedForTime += 1;
          results[index] = { name: target.name, title: target.title, ok: false, tested: false, code: 'GEO_NOT_TESTED_TIME_LIMIT' };
          continue;
        }
        // Space out requests to the same production map server; this is a read-only probe.
        const wait = lastStart + LAYER_CHECK_SPACING_MS - now();
        lastStart = Math.max(now(), lastStart + LAYER_CHECK_SPACING_MS);
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        const probe = service === 'WMS' ? wmsProbeUrl(requestUrl, version, target, format) : wfsProbeUrl(requestUrl, version, target.name);
        results[index] = { name: target.name, title: target.title, ...(await probeLayer(probe, service)) };
      }
    };
    await Promise.all(Array.from({ length: Math.min(LAYER_CHECK_PARALLEL, slice.length) }, worker));
    const working = results.filter((item) => item.ok === true).length;
    const nextOffset = offset + slice.length < targets.length ? offset + slice.length : null;
    return {
      requestUrl: requestUrl.toString(), service, version, layerCount: targets.length, offset, checked: slice.length - stoppedForTime,
      working, failed: slice.length - working - stoppedForTime, notTested: stoppedForTime, results,
      complete: stoppedForTime === 0 && nextOffset === null, nextOffset,
      ...(nextOffset !== null ? { continueNote: `Katmanların tamamı denetlenmedi: ${targets.length} katmandan ${offset + 1}-${offset + slice.length} arası denendi. Kalanlar için aynı URL ile offset=${nextOffset} kullanarak tekrar çağır.` } : {}),
      ...(stoppedForTime ? { incompleteReason: `${stoppedForTime} katman süre sınırı nedeniyle denenmedi; bunlar için sonuç yok.` } : {}),
      networkPerspective: 'hafize_server', requiredWording: 'Hafize sunucusundan erişilemedi', forbiddenWording: 'çalışmıyor',
      note: 'Her katman Hafize sunucusunun ağından tek, küçük ve salt okunur bir istekle sınandı (WMS için 16x16 GetMap, WFS için tek nesnelik GetFeature). Hata alan katman için “çalışmıyor” deme; “Hafize sunucusundan erişilemedi” veya servisin döndürdüğü hata metnini aktar. Denenmeyen katmanları başarılı ya da başarısız sayma.',
    };
  }
  async function probeLayer(url: URL, service: string): Promise<Record<string, unknown>> {
    const startedAt = now();
    let response: Response;
    try {
      response = await probeFetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(LAYER_PROBE_TIMEOUT_MS), headers: { Accept: service === 'WMS' ? 'image/*,application/xml,text/xml' : 'application/xml,text/xml,application/json', 'User-Agent': 'Hafize-GeoLayerCheck/1.0' } });
    } catch (error) {
      const code = error instanceof WebToolError && error.code === 'WEB_ADDRESS_BLOCKED' ? 'GEO_BLOCKED_HOST'
        : error instanceof WebToolError && error.code === 'WEB_RESPONSE_TOO_LARGE' ? 'GEO_LAYER_RESPONSE_TOO_LARGE'
        : error instanceof Error && (error.name === 'TimeoutError' || (error as { code?: string }).code === 'WEB_TIMEOUT') ? 'GEO_SERVICE_TIMEOUT' : 'GEO_SERVICE_UNREACHABLE';
      return { ok: false, tested: true, code, ms: now() - startedAt };
    }
    const ms = now() - startedAt;
    const contentType = (response.headers.get('content-type') || '').split(';')[0]!.trim().toLowerCase();
    if (!response.ok) { await response.body?.cancel().catch(() => {}); return { ok: false, tested: true, code: 'GEO_LAYER_HTTP_' + response.status, status: response.status, ms }; }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const head = new TextDecoder().decode(bytes.slice(0, 4096));
    if (/<(?:[\w-]+:)?(?:ServiceExceptionReport|ExceptionReport|ServiceException)\b/i.test(head)) {
      const message = head.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
      return { ok: false, tested: true, code: 'GEO_LAYER_SERVICE_EXCEPTION', message, ms };
    }
    if (service === 'WMS') {
      const image = contentType.startsWith('image/') && bytes.length > 0;
      return image ? { ok: true, tested: true, contentType, bytes: bytes.length, ms } : { ok: false, tested: true, code: 'GEO_LAYER_UNEXPECTED_RESPONSE', contentType, ms };
    }
    return bytes.length > 0 ? { ok: true, tested: true, contentType, bytes: bytes.length, ms } : { ok: false, tested: true, code: 'GEO_LAYER_EMPTY_RESPONSE', ms };
  }
  return Object.freeze({ capabilities, batch, layerCheck });
}
