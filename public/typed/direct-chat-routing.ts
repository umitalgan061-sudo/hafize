import { isFastStandaloneChat } from '../../lib/fast-chat-routing.ts';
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
  if(isFastStandaloneChat(value))return true;
  if(typeof value!=='string'||value.length>240)return false;
  const t=value.toLocaleLowerCase('tr-TR').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').replace(/[!?.,;:]+/g,' ').replace(/\s+/g,' ').trim();
  return /^(?:(?:merhaba|selam|hey|gunaydin|iyi aksamlar|iyi geceler)(?: hafize)?|(?:merhaba nasilsin|selam nasilsin|nasilsin|sen kimsin|kimsin|adin ne|ismin ne)(?: hafize)?|(?:merhaba |selam )?kendini(?: turkce olarak)? (?:kisaca )?tanit(?: ve hangi konularda bana yardimci olabilecegini acikla)?|(?:hangi konularda bana yardimci olabilirsin|neler yapabilirsin|ne yapabilirsin))$/.test(t);
}

export function shouldUseChatTools(value:unknown, enabled:boolean, provider:string):boolean {
  return provider!=='local'&&enabled&&!isDirectQuizTurn(value)&&!isSimpleChatTurn(value);
}

/** Explicit external work is not ordinary text generation. This classification
 * can request one-turn consent, never grant permissions or authorize a write. */
export function isExplicitProjectTask(value:unknown):boolean{
  if(typeof value!=='string'||value.length>16000||/^\s*[>"“`]|[`]{3}/.test(value))return false;
  const t=value.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i');
  if(/\b(?:nasil|nedir|ne demek|ornek olarak|tavsiye|oneri|sadece oku|yalnizca oku|salt okunur|degisiklik yapma|merge etme|canliya alma)\b/.test(t)||/\b(?:istemiyorum|istemiyoruz|yapma|gelistirme|guncelleme|duzeltme)\b/.test(t)||/\?\s*$/.test(t))return false;
  return /\b(?:retake|hafize|github|repo\w*|depo\w*|proje\w*|uygulama\w*|kale muhafizi|usb question assistant|borsa gunlugu|firebase)\b/.test(t)
    && /\b(?:gelistir|guncelle|duzelt|iyilestir|merge et|canliya al|deploy et|commit et|pr ac|pr olustur|kodla)\w*/.test(t);
}
