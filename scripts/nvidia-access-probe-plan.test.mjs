import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PROBED_MODELS, classify, probeBody, probeTargets, table } from './nvidia-access-probe-plan.mjs';

test('targets are deduplicated, validated and capped', () => {
  const chain = Array.from({ length: 12 }, (_, i) => `nvidia/m-${i}`);
  assert.equal(probeTargets(chain).length, MAX_PROBED_MODELS);
  assert.deepEqual(probeTargets(['a/b', 'a/b', ' ', 'bad id', 'c/d'], ['a/b', 'x/y']), ['a/b', 'c/d', 'x/y']);
});

test('probe body is small and turns thinking off for nemotron', () => {
  const body = probeBody('nvidia/nemotron-x');
  assert.equal(body.max_tokens, 64);
  assert.equal(body.stream, false);
  assert.equal(body.chat_template_kwargs.enable_thinking, false);
  assert.equal(probeBody('z-ai/glm').chat_template_kwargs, undefined);
});

test('classification never carries model text', () => {
  const ok = classify(200, { choices: [{ message: { content: 'gizli metin', tool_calls: [{}] } }] }, 900, true);
  assert.deepEqual(ok, { listed: true, status: 200, ms: 900, verdict: 'erişilebilir', tools: true });
  assert.equal(classify(429, null, 10, true).verdict, 'kota veya hız sınırı');
  assert.equal(classify(404, null, 10, false).verdict, 'bu anahtarla yok');
  assert.equal(classify(401, null, 10, false).verdict, 'anahtar yetkisiz');
  assert.equal(classify(0, null, 45000, true).verdict, 'zaman aşımı veya ağ hatası');
  assert.ok(!JSON.stringify(ok).includes('gizli'));
});

test('table has one row per model', () => {
  const text = table([['a/b', classify(200, {}, 5, true)], ['c/d', classify(503, null, 7, false)]]);
  assert.equal(text.split('\n').length, 4);
  assert.match(text, /sağlayıcı hatası/);
});
