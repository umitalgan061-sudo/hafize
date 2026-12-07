/** Keep self-contained multiple-choice questions out of the mutation-capable agent loop. */
export function isDirectQuizTurn(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 24000) return false;
  const text = value.normalize('NFKC').replace(/\r\n?/g, '\n');
  if (!/(?:birini\s+seçin|birini\s+seçiniz|doğru\s+seçeneği\s+işaretle|choose\s+one|select\s+one)/iu.test(text)) return false;
  // Explicit requests for research, tools, external changes or attachments retain the agent path.
  if (/(?:https?:\/\/|github|\bweb\b|internetten|araştır|kaynak\s+bul|dosya\s+(?:aç|oku|yükle)|canlıya\s+al|deploy|\bcommit\b|\bmerge\b|görsel\s+üret)/iu.test(text.replace(/İ/g, 'i'))) return false;
  const options = [...text.matchAll(/^\s*\*{0,2}([A-E])[.)]\*{0,2}\s*(?=\S)/gmu)].map(m => m[1]);
  return options.length >= 3 && options.length <= 5 && options.every((letter, index) => letter === 'ABCDE'[index]);
}

/** Retry only once at the caller, before displaying any text, and never an agent operation. */
export function canRetryDirectChat(endpoint: string, content: string, aborted: boolean, error: unknown): boolean {
  if (endpoint !== '/api/chat' || content.length > 0 || aborted || !error || typeof error !== 'object') return false;
  const e = error as {code?: unknown; status?: unknown};
  return ['SSE_NETWORK_ERROR','SSE_READ_ERROR','SSE_STREAM_ERROR','SSE_BODY_MISSING','STREAM_INTERRUPTED'].includes(String(e.code || ''))
    || [502,503,504].includes(Number(e.status));
}

// Explicit off must survive persistence; legacy records without a flag retain tool access.
export function normalizeChatTools(value:unknown):boolean { return value !== false; }

/** Only unmistakably self-contained greetings and identity questions bypass the agent.
 * Do not classify broad research, previous-task references or mixed instructions as casual chat.
 */
export function isSimpleChatTurn(value:unknown):boolean {
  if(typeof value!=='string'||value.length>240)return false;
  const t=value.toLocaleLowerCase('tr-TR').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').replace(/[!?.,;:]+/g,' ').replace(/\s+/g,' ').trim();
  return /^(?:(?:merhaba|selam|hey|gunaydin|iyi aksamlar|iyi geceler)(?: hafize)?|(?:nasilsin|sen kimsin|kimsin|adin ne|ismin ne)(?: hafize)?|(?:merhaba |selam )?kendini(?: turkce olarak)? tanit(?: ve hangi konularda bana yardimci olabilecegini acikla)?|(?:hangi konularda bana yardimci olabilirsin|neler yapabilirsin|ne yapabilirsin))$/.test(t);
}

export function shouldUseChatTools(value:unknown, enabled:boolean, provider:string):boolean {
  return provider!=='local'&&enabled&&!isDirectQuizTurn(value)&&!isSimpleChatTurn(value);
}
