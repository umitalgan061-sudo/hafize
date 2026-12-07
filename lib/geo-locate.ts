// Coarse location (country only) is derived from the request IP via an offline
// database — no member IP ever leaves the server. Precise coordinates come only
// from the member's own device, and only after the browser location prompt is
// explicitly granted (see POST /api/account/location).
import geoip from 'geoip-country';
import type { IncomingMessage } from 'node:http';

export function clientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : '';
  const raw = (first || req.socket?.remoteAddress || '').trim();
  const ip = raw.replace(/^::ffff:/i, '').replace(/%.*$/, '');
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : '';
}

export function coarseCountry(ip: string): { country: string; countryName: string } {
  if (!ip) return { country: '', countryName: '' };
  try {
    const hit = geoip.lookup(ip) as { country?: string; name?: string } | null;
    if (!hit || !hit.country) return { country: '', countryName: '' };
    return { country: String(hit.country), countryName: String(hit.name || hit.country) };
  } catch {
    return { country: '', countryName: '' };
  }
}

export function deviceLabel(ua: string | undefined): string {
  if (!ua || typeof ua !== 'string') return '';
  const s = ua.slice(0, 400);
  const os = /Android/i.test(s) ? 'Android'
    : /iPhone|iPad|iPod/i.test(s) ? 'iOS'
    : /Windows NT/i.test(s) ? 'Windows'
    : /Mac OS X|Macintosh/i.test(s) ? 'macOS'
    : /CrOS/i.test(s) ? 'ChromeOS'
    : /Linux/i.test(s) ? 'Linux' : '';
  const browser = /Edg\//i.test(s) ? 'Edge'
    : /OPR\/|Opera/i.test(s) ? 'Opera'
    : /SamsungBrowser/i.test(s) ? 'Samsung'
    : /Firefox\//i.test(s) ? 'Firefox'
    : /Chrome\//i.test(s) ? 'Chrome'
    : /Safari\//i.test(s) ? 'Safari' : '';
  const kind = /iPad|Tablet/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s)) ? 'Tablet' : /iPhone|iPod|Android|Mobile/i.test(s) ? 'Telefon' : /Windows NT|Macintosh|Mac OS X|CrOS|Linux/i.test(s) ? 'Bilgisayar' : '';
  return [kind, os, browser].filter(Boolean).join(' · ');
}

// Combined coarse capture for a single request.
export function requestGeo(req: IncomingMessage): { ip: string; country: string; countryName: string; device: string } {
  const ip = clientIp(req);
  const { country, countryName } = coarseCountry(ip);
  return { ip, country, countryName, device: deviceLabel(req.headers['user-agent'] as string | undefined) };
}
