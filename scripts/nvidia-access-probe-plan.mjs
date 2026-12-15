// Pure helpers for scripts/nvidia-access-probe.mjs (unit-tested, no network, no secrets).

export const MAX_PROBED_MODELS = 8;
export const GAP_MS = 2_000; // well under the free tier's 40 requests a minute

/** The models Hafize actually routes to, deduplicated and capped so one run stays small. */
export function probeTargets(chain, extra = []) {
  const ids = [...chain, ...extra].map((id) => String(id || '').trim()).filter((id) => /^[a-z0-9._-]+\/[a-z0-9._-]+$/i.test(id));
  return [...new Set(ids)].slice(0, MAX_PROBED_MODELS);
}

/** One small chat call per model that also shows whether it can call a tool. */
export function probeBody(model) {
  return {
    model, stream: false, max_tokens: 64, temperature: 0,
    ...(/nemotron/i.test(model) ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    tools: [{ type: 'function', function: { name: 'saat_kac', description: 'Şu anki saati döndürür.', parameters: { type: 'object', properties: {} } } }],
    messages: [{ role: 'user', content: 'Saat kaç? Yanıt vermek için saat_kac aracını kullan.' }]
  };
}

/** Turns an HTTP status (and parsed body when 200) into a row without any response text. */
export function classify(status, body, ms, listed) {
  const row = { listed, status, ms };
  if (status === 200) {
    const message = body?.choices?.[0]?.message || {};
    return { ...row, verdict: 'erişilebilir', tools: Array.isArray(message.tool_calls) && message.tool_calls.length > 0 };
  }
  const verdict = status === 401 || status === 403 ? 'anahtar yetkisiz'
    : status === 404 ? 'bu anahtarla yok'
    : status === 429 ? 'kota veya hız sınırı'
    : status === 0 ? 'zaman aşımı veya ağ hatası'
    : status >= 500 ? 'sağlayıcı hatası' : 'başarısız';
  return { ...row, verdict, tools: false };
}

/** Markdown table; never contains the key or model output. */
export function table(rows) {
  const lines = ['| Model | Listede | Sonuç | HTTP | Süre | Araç çağrısı |', '|---|---|---|---|---|---|'];
  for (const [model, row] of rows) lines.push(`| \`${model}\` | ${row.listed ? 'evet' : 'hayır'} | ${row.verdict} | ${row.status || '-'} | ${row.ms} ms | ${row.tools ? 'evet' : 'hayır'} |`);
  return lines.join('\n');
}
