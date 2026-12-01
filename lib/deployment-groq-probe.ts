import type { DatabaseSync } from 'node:sqlite';
import { createGroqChat, GROQ_CHAT_MODELS } from './groq-chat.ts';

// An operator can request two synthetic completions during one short deployment window.
export async function deploymentGroqProbe(db: DatabaseSync, until?: string) {
  const remainingMs = Date.parse(until ?? '') - Date.now();
  if (!until || !(remainingMs > 0 && remainingMs <= 600_000)) return;
  db.exec('CREATE TABLE IF NOT EXISTS groq_deploy_probes (deadline TEXT PRIMARY KEY)');
  if (!db.prepare('INSERT OR IGNORE INTO groq_deploy_probes VALUES (?)').run(until).changes) return;
  const chat = createGroqChat();
  const signal = AbortSignal.timeout(Math.min(remainingMs, 30_000));
  for (const lane of ['text', 'voice'] as const) {
    const started = Date.now();
    try {
      const response = await chat.open({
        messages: [{role: 'user', content: 'Türkiye’nin başkenti neresidir? Tek bir Türkçe cümleyle yanıtla.'}],
        max_tokens: 384
      }, signal, lane === 'voice');
      const firstTextMs = Date.now() - started;
      if (!response) throw Error();
      let content = '';
      let done = false;
      for (const line of (await response.text()).split(/\r?\n/)) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') { done = true; break; }
        const frame = JSON.parse(data);
        if (frame.error) throw Error();
        content += frame.choices?.[0]?.delta?.content || '';
      }
      console.info('hafize.groq_probe', JSON.stringify({
        model: GROQ_CHAT_MODELS[lane], done, mentionsAnkara: /ankara/i.test(content),
        firstTextMs, totalMs: Date.now() - started
      }));
    } catch {
      console.warn('hafize.groq_probe failed', lane);
    }
  }
}
