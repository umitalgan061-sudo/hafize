// Keeps credentials out of backup snapshots (owner rule: "API anahtarları, parolalar ve oturum
// bilgileri yedeklenmesin"). Snapshots hold memories, rules, task results, run history and user
// skills; a user may have pasted a key into any of them. Before encryption every string is checked
// against the server's own secret environment values and against well-known credential shapes,
// and matches are replaced. The caller leaves image bytes out (base64 can look like anything).
export const REDACTED = '[gizli değer yedeğe alınmadı]';
const SECRET_ENV = /(TOKEN|SECRET|PASSWORD|PASSPHRASE|API_?KEY|PRIVATE|CREDENTIAL|_KEY$|^KEY$)/i;
const SHAPES: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bnvapi-[A-Za-z0-9_-]{20,}/g,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g
];

/** Secret values the server itself holds, longest first so a value inside another is not left half. */
export function secretValues(env: Record<string, string | undefined>): string[] {
  return [...new Set(Object.entries(env).filter(([k, v]) => SECRET_ENV.test(k) && typeof v === 'string' && v.trim().length >= 12).map(([, v]) => v!.trim()))].sort((a, b) => b.length - a.length);
}

/** Returns a copy with credentials replaced, and how many were replaced. Never returns the matches. */
export function redactSecrets<T>(value: T, secrets: readonly string[]): { value: T; redacted: number } {
  let redacted = 0;
  const scrub = (text: string) => {
    let out = text;
    for (const secret of secrets) if (out.includes(secret)) { redacted += out.split(secret).length - 1; out = out.split(secret).join(REDACTED); }
    for (const shape of SHAPES) out = out.replace(shape, () => { redacted += 1; return REDACTED; });
    return out;
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return scrub(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, walk(item)]));
    return v;
  };
  return { value: walk(value) as T, redacted };
}
