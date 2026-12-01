import { describe, expect, it } from 'vitest';
import { isDirectQuizTurn, canRetryDirectChat } from './direct-chat-routing.ts';
describe('self-contained quiz routing', () => {
  const quiz = 'Soruları cevapla;\nAşağıdakilerden hangisi pazarlama planlamasında yer almaz?\nSoru 3Lütfen birini seçin:\nA.\nStrateji\nB.\nKarma\nC.\nHedefler\nD.\nPazar analizi\nE.\nUygulama';
  it('routes the reported Turkish quiz directly', () => expect(isDirectQuizTurn(quiz)).toBe(true));
  it('accepts markdown choices', () => expect(isDirectQuizTurn('Lütfen birini seçin:\n**A.** Bir\n**B.** İki\n**C.** Üç')).toBe(true));
  it('keeps research, malformed options and development tasks on the agent route', () => {
    expect(isDirectQuizTurn('İnternetten araştır: '+quiz)).toBe(false);
    expect(isDirectQuizTurn('GitHub üzerinde düzelt ve canlıya al.')).toBe(false);
    expect(isDirectQuizTurn('Birini seçin:\nA. Bir\nC. Üç\nD. Dört')).toBe(false);
  });
});
describe('bounded safe chat retry', () => {
  it('allows transient failures before any text', () => {
    expect(canRetryDirectChat('/api/chat','',false,{code:'STREAM_INTERRUPTED'})).toBe(true);
    expect(canRetryDirectChat('/api/chat','',false,{status:503})).toBe(true);
  });
  it('never retries agents, partial answers, cancellation or authorization errors', () => {
    expect(canRetryDirectChat('/api/agent/run','',false,{code:'STREAM_INTERRUPTED'})).toBe(false);
    expect(canRetryDirectChat('/api/chat','partial',false,{code:'SSE_READ_ERROR'})).toBe(false);
    expect(canRetryDirectChat('/api/chat','',true,{status:503})).toBe(false);
    expect(canRetryDirectChat('/api/chat','',false,{status:401})).toBe(false);
  });
});
